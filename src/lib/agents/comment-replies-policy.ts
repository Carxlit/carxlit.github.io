/**
 * Política pura de respuestas a comentarios (sin red ni IA, testeable):
 * máximo 15 respuestas por publicación/Reel en total, prioridad a preguntas
 * y debate, spam fuera y registro anti-duplicado por publicación.
 */
export const MAX_REPLIES_PER_POST = 15;
export const MAX_REPLIES_PER_CYCLE = 6;

export interface PendingLike {
  key: string;
  network: 'instagram' | 'facebook';
  commentId: string;
  postId: string;
  postKey: string;
  text: string;
  author: string;
  post: string;
  timestamp?: number;
  likeCount?: number;
}

export interface PostReplyRecord {
  sent: number;
  lastAt: number;
}

export interface ReplyRegistry {
  ids: string[];
  byPost: Record<string, PostReplyRecord>;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const SPAM_PATTERNS: RegExp[] = [
  /https?:\/\//,
  /\bwww\./,
  /\b(telegram|whatsapp|wa\.me|t\.me)\b/,
  /\b(gana|ganar|ingresos?|dinero facil|inversion|crypto|cripto|bitcoin|casino|apuestas?|prestamos?)\b/,
  /\b(sigueme|follow me|follow back|f4f|sub x sub)\b/,
  /\b(compra|comprar|oferta|descuento|promo|promocion|venta|vendo)\b.*\b(ya|ahora|link|bio|perfil)\b/,
  /(.)\1{7,}/,
];

/** Spam/publicidad/sin contenido: no se responde ni consume cupo del Reel. */
export function isSpamComment(text: string): boolean {
  const raw = String(text || '');
  const t = normalize(raw);
  if (!t) return true;
  // Solo etiquetas, emojis o puntuación: sin letras con contenido.
  const letters = t.replace(/@[\w.]+/g, '').replace(/[^a-zñ]/g, '');
  if (letters.length < 3) return true;
  return SPAM_PATTERNS.some((re) => re.test(t));
}

const QUESTION_START =
  /^(que|como|cuando|donde|por que|porque|cual|cuales|quien|quienes|cuanto|cuanta|cuantos|cuantas|es verdad|es cierto|hay|tienen|pueden|se puede)\b/;
const DEBATE_MARKERS = [
  'fuente',
  'fuentes',
  'datos',
  'prueba',
  'pruebas',
  'evidencia',
  'no creo',
  'no estoy de acuerdo',
  'eso no es',
  'mentira',
  'falso',
  'verdad',
  'opino',
  'creo que',
  'pienso que',
  'debate',
  'explica',
  'expliquen',
  'aclara',
  'aclaren',
  'y el gobierno',
  'y la cifra',
];

/** Mayor puntaje = responder antes. Preguntas y debate primero. */
export function scoreComment(c: Pick<PendingLike, 'text' | 'likeCount'>): number {
  const t = normalize(c.text);
  let score = 0;
  if (t.includes('?') || t.includes('¿')) score += 50;
  if (QUESTION_START.test(t)) score += 30;
  let debate = 0;
  for (const marker of DEBATE_MARKERS) {
    if (t.includes(marker)) debate += 15;
  }
  score += Math.min(debate, 45);
  if (t.length >= 40 && t.length <= 280) score += 10;
  else if (t.length > 280) score += 4;
  if (t.includes('!') || t.includes('¡')) score += 5;
  score += Math.min(Number(c.likeCount || 0), 20);
  return score;
}

export interface Selection<T extends PendingLike> {
  selected: (T & { score: number })[];
  /** Spam/duplicados: marcar atendidos sin responder ni consumir cupo. */
  skipped: T[];
  /** Válidos pero fuera por tope del Reel o del lote: quedan para otro ciclo o envejecen. */
  deferred: number;
}

/**
 * Elige candidatos respetando el tope total por publicación.
 * `answeredByPost` = respuestas ya hechas en cada post (registro + ya visibles en la red).
 * Una respuesta por autor y publicación; texto repetido en el mismo post se salta.
 */
export function selectCandidates<T extends PendingLike>(
  pending: T[],
  answeredByPost: Record<string, number>,
  opts: { perPostCap?: number; maxCandidates?: number } = {}
): Selection<T> {
  const perPostCap = Math.max(1, Math.min(opts.perPostCap ?? MAX_REPLIES_PER_POST, MAX_REPLIES_PER_POST));
  const maxCandidates = opts.maxCandidates ?? MAX_REPLIES_PER_CYCLE * 2;
  const skipped: T[] = [];
  const seenKeys = new Set<string>();
  const seenAuthorPost = new Set<string>();
  const seenTextPost = new Set<string>();
  const valid: (T & { score: number })[] = [];

  for (const c of pending) {
    if (seenKeys.has(c.key) || isSpamComment(c.text)) {
      skipped.push(c);
      continue;
    }
    seenKeys.add(c.key);
    const authorKey = `${c.postKey}|${normalize(c.author)}`;
    const textKey = `${c.postKey}|${normalize(c.text)}`;
    if ((c.author && seenAuthorPost.has(authorKey)) || seenTextPost.has(textKey)) {
      skipped.push(c);
      continue;
    }
    if (c.author) seenAuthorPost.add(authorKey);
    seenTextPost.add(textKey);
    valid.push({ ...c, score: scoreComment(c) });
  }

  valid.sort((a, b) => b.score - a.score || (a.timestamp ?? 0) - (b.timestamp ?? 0));

  const selected: (T & { score: number })[] = [];
  const takenByPost: Record<string, number> = {};
  let deferred = 0;
  for (const c of valid) {
    const already = answeredByPost[c.postKey] || 0;
    const taken = takenByPost[c.postKey] || 0;
    if (already + taken >= perPostCap || selected.length >= maxCandidates) {
      deferred++;
      continue;
    }
    takenByPost[c.postKey] = taken + 1;
    selected.push(c);
  }
  return { selected, skipped, deferred };
}

/** Lee el registro viejo `{ids:[...]}` y el nuevo `{ids, byPost}` sin perder atendidos. */
export function normalizeRegistry(raw: unknown): ReplyRegistry {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReplyRegistry>;
  const ids = Array.isArray(r.ids) ? r.ids.filter((x): x is string => typeof x === 'string') : [];
  const byPost: Record<string, PostReplyRecord> = {};
  if (r.byPost && typeof r.byPost === 'object') {
    for (const [k, v] of Object.entries(r.byPost)) {
      const sent = Number((v as PostReplyRecord)?.sent || 0);
      const lastAt = Number((v as PostReplyRecord)?.lastAt || 0);
      if (sent > 0) byPost[k] = { sent, lastAt };
    }
  }
  return { ids: Array.from(new Set(ids)), byPost };
}

export function recordReply(registry: ReplyRegistry, c: PendingLike, now = Date.now()): void {
  if (!registry.ids.includes(c.key)) registry.ids.push(c.key);
  const prev = registry.byPost[c.postKey] || { sent: 0, lastAt: 0 };
  registry.byPost[c.postKey] = { sent: prev.sent + 1, lastAt: now };
}

/** Poda: ids recientes y conteos de publicaciones de los últimos 30 días (máx. 500 posts). */
export function pruneRegistry(registry: ReplyRegistry, now = Date.now()): ReplyRegistry {
  const cutoff = now - 30 * 86_400_000;
  const byPost = Object.fromEntries(
    Object.entries(registry.byPost)
      .filter(([, v]) => v.lastAt >= cutoff)
      .sort((a, b) => b[1].lastAt - a[1].lastAt)
      .slice(0, 500)
  );
  return { ids: registry.ids.slice(-5000), byPost };
}

/** Tope por Reel desde env, siempre entre 1 y 15 (Carlos pidió 10–15; defecto 15). */
export function perPostCapFromEnv(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return MAX_REPLIES_PER_POST;
  return Math.max(1, Math.min(Math.floor(n), MAX_REPLIES_PER_POST));
}

export function shadowModeFromEnv(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}
