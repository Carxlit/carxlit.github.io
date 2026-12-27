import path from 'path';
import { z } from 'zod';
import { readJsonFile, writeJsonFileAtomic } from '@/lib/storage/json-store';
import { getStoredCredentials } from '@/lib/config/credentials-manager';
import { generateObjectWithFallback } from '@/lib/ai/gemini';
import {
  MAX_REPLIES_PER_CYCLE,
  MAX_REPLIES_PER_POST,
  normalizeRegistry,
  perPostCapFromEnv,
  pruneRegistry,
  recordReply,
  selectCandidates,
  shadowModeFromEnv,
  type PendingLike,
} from './comment-replies-policy';

/**
 * Respuestas automáticas a comentarios de Instagram y Facebook: responder rápido le dice al algoritmo que la
 * publicación conversa y sube su alcance. Una sola llamada a la IA por ciclo, máximo MAX_REPLIES por ciclo y
 * máximo 15 respuestas en total por publicación/Reel (COMMENT_REPLIES_PER_POST, 1–15), priorizando
 * preguntas y debate; spam/publicidad no se responde ni consume cupo.
 *
 * Permisos del token: instagram_manage_comments (Instagram) y pages_manage_engagement + pages_read_user_content (Facebook).
 * Si faltan, el ciclo lo avisa en el log y sigue (no rompe nada). Desactivar con COMMENT_REPLIES=false.
 * Sombra con COMMENT_REPLIES_SHADOW=true: loguea qué respondería sin enviar ni marcar atendidos.
 * En storage/replied_comments.json se guardan ids atendidos y conteo de respuestas por publicación.
 */
const GRAPH = 'https://graph.facebook.com/v23.0';
const STORE_PATH = path.join(process.cwd(), 'storage', 'replied_comments.json');
export const MAX_REPLIES = MAX_REPLIES_PER_CYCLE;
export { MAX_REPLIES_PER_POST };
export const MAX_AGE_MS = 5 * 86_400_000; // 5 días

export type Pending = PendingLike;

export interface CollectResult {
  pending: Pending[];
  postsChecked: number;
  /** Respuestas ya visibles por publicación (cuentan para el tope de 15/Reel). */
  answeredByPost: Record<string, number>;
}

async function api(method: 'GET' | 'POST', url: string, token: string, body?: Record<string, string>): Promise<any> {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: body ? new URLSearchParams(body).toString() : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  return res.json();
}

const permissionError = (r: any) => r?.error && [10, 200, 190].includes(r.error.code);

/**
 * Pide los últimos 50 posts con fields=id,timestamp,comments_count,caption (una sola llamada)
 * y consulta /comments SOLO de los que tengan comments_count > 0 y timestamp de los últimos 5 días.
 */
export async function collectInstagram(igId: string, token: string, done: Set<string>): Promise<CollectResult> {
  const pending: Pending[] = [];
  const answeredByPost: Record<string, number> = {};
  let postsChecked = 0;
  const me = await api('GET', `${GRAPH}/${igId}?fields=username`, token);
  const media = await api('GET', `${GRAPH}/${igId}/media?fields=id,timestamp,comments_count,caption&limit=50`, token);
  if (permissionError(media)) {
    console.warn('[Comentarios] Instagram sin permiso para leer media:', media?.error?.message);
    return { pending, postsChecked, answeredByPost };
  }
  const now = Date.now();
  const eligible = (media?.data || []).filter((m: any) => {
    const count = Number(m.comments_count || 0);
    if (count <= 0) return false;
    if (!m.timestamp) return false;
    const t = new Date(m.timestamp).getTime();
    if (isNaN(t)) return false;
    return now - t <= MAX_AGE_MS;
  });

  for (const m of eligible) {
    postsChecked++;
    const cs = await api('GET', `${GRAPH}/${m.id}/comments?fields=id,text,username,timestamp,like_count,replies.limit(5){id,username}&limit=50`, token);
    if (permissionError(cs)) {
      console.warn('[Comentarios] Instagram sin permiso instagram_manage_comments:', cs?.error?.message);
      return { pending, postsChecked, answeredByPost };
    }
    const postKey = `ig:${m.id}`;
    for (const c of cs?.data || []) {
      const key = `ig:${c.id}`;
      if (me?.username && c.username === me.username) continue;
      if (c.replies?.data?.length) {
        // Ya tiene respuesta: cuenta para el tope del Reel y no se vuelve a responder.
        answeredByPost[postKey] = (answeredByPost[postKey] || 0) + 1;
        continue;
      }
      if (done.has(key)) continue;
      const t = new Date(c.timestamp).getTime();
      if (!isNaN(t) && now - t > MAX_AGE_MS) continue;
      pending.push({
        key,
        network: 'instagram',
        commentId: c.id,
        postId: m.id,
        postKey,
        text: String(c.text || ''),
        author: c.username || '',
        post: String(m.caption || '').slice(0, 300),
        timestamp: isNaN(t) ? undefined : t,
        likeCount: Number(c.like_count || 0),
      });
    }
  }
  return { pending, postsChecked, answeredByPost };
}

/**
 * Pide los últimos 40 posts con fields=id,message,created_time,comments.summary(true).limit(0)
 * y consulta los comentarios solo de los que tengan summary.total_count > 0 y created_time de los últimos 5 días.
 */
export async function collectFacebook(pageId: string, token: string, done: Set<string>): Promise<CollectResult> {
  const pending: Pending[] = [];
  const answeredByPost: Record<string, number> = {};
  let postsChecked = 0;
  const posts = await api(
    'GET',
    `${GRAPH}/${pageId}/posts?fields=id,message,created_time,comments.summary(true).limit(0)&limit=40`,
    token
  );
  if (permissionError(posts)) {
    console.warn('[Comentarios] Facebook sin permiso para leer posts:', posts?.error?.message);
    return { pending, postsChecked, answeredByPost };
  }
  const now = Date.now();
  const eligible = (posts?.data || []).filter((p: any) => {
    const count = Number(p.comments?.summary?.total_count || 0);
    if (count <= 0) return false;
    if (!p.created_time) return false;
    const t = new Date(p.created_time).getTime();
    if (isNaN(t)) return false;
    return now - t <= MAX_AGE_MS;
  });

  for (const p of eligible) {
    postsChecked++;
    const cs = await api(
      'GET',
      `${GRAPH}/${p.id}/comments?fields=id,message,from,created_time,comment_count,like_count&filter=toplevel&limit=50`,
      token
    );
    if (permissionError(cs)) {
      console.warn('[Comentarios] Facebook sin permiso pages_manage_engagement:', cs?.error?.message);
      return { pending, postsChecked, answeredByPost };
    }
    const postKey = `fb:${p.id}`;
    for (const c of cs?.data || []) {
      const key = `fb:${c.id}`;
      if (c.from?.id === pageId) continue;
      if (c.comment_count > 0) {
        answeredByPost[postKey] = (answeredByPost[postKey] || 0) + 1;
        continue;
      }
      if (done.has(key)) continue;
      const t = new Date(c.created_time).getTime();
      if (!isNaN(t) && now - t > MAX_AGE_MS) continue;
      pending.push({
        key,
        network: 'facebook',
        commentId: c.id,
        postId: p.id,
        postKey,
        text: String(c.message || ''),
        author: c.from?.name || '',
        post: String(p.message || '').slice(0, 300),
        timestamp: isNaN(t) ? undefined : t,
        likeCount: Number(c.like_count || 0),
      });
    }
  }
  return { pending, postsChecked, answeredByPost };
}

const ReplySchema = z.object({
  replies: z.array(z.object({ index: z.number(), reply: z.string() })),
});

/** Redacta las respuestas de un lote de comentarios. reply vacío = no responder (insultos, spam, publicidad) */
export async function draftReplies(items: Pending[]): Promise<Map<number, string>> {
  const { replies } = await generateObjectWithFallback({
    schema: ReplySchema,
    label: 'Respuestas a comentarios',
    temperature: 0.6,
    system:
      'Eres el community manager de "Punto Ciego", un medio de noticias y análisis. Respondes comentarios de redes sociales en el MISMO idioma del comentario. ' +
      'Tono cercano, respetuoso y breve (máximo 180 caracteres, como mucho un emoji). Agradece, aporta una idea o invita a leer el análisis completo en el enlace de la biografía. ' +
      'NUNCA inventes datos, cifras ni hechos que no estén en el texto de la publicación. No tomes partido político ni discutas. No pongas enlaces. ' +
      'Si el comentario es un insulto, spam, publicidad, una estafa, o no tiene contenido (solo etiquetas o emojis sueltos), devuelve reply vacío para no responder.',
    prompt:
      items.map((c, i) => `[${i}] Publicación: "${c.post}"\nComentario de ${c.author}: "${c.text.slice(0, 400)}"`).join('\n\n') +
      '\n\nDevuelve una respuesta por cada índice.',
  });
  return new Map(replies.map((r) => [r.index, r.reply.trim().slice(0, 220)]));
}

export async function replyToComments(): Promise<void> {
  if (process.env.COMMENT_REPLIES === 'false') return;
  const shadow = shadowModeFromEnv(process.env.COMMENT_REPLIES_SHADOW);
  const perPostCap = perPostCapFromEnv(process.env.COMMENT_REPLIES_PER_POST);
  const creds = getStoredCredentials();
  const token = creds.facebookAccessToken;
  if (!token) return;
  const registry = normalizeRegistry(readJsonFile<unknown>(STORE_PATH, { ids: [] }));
  const done = new Set(registry.ids);
  const empty: CollectResult = { pending: [], postsChecked: 0, answeredByPost: {} };

  const igId = (process.env.INSTAGRAM_USER_ID || '').trim();
  const igResult = igId
    ? await collectInstagram(igId, token, done).catch((e) => {
        console.warn('[Comentarios] Instagram:', e?.message);
        return empty;
      })
    : empty;

  const fbResult = creds.facebookPageId
    ? await collectFacebook(creds.facebookPageId, token, done).catch((e) => {
        console.warn('[Comentarios] Facebook:', e?.message);
        return empty;
      })
    : empty;

  const totalPostsChecked = igResult.postsChecked + fbResult.postsChecked;
  const allPending = [...igResult.pending, ...fbResult.pending];

  // Tope por Reel: registro propio + respuestas ya visibles en la red (el mayor, sin doble conteo).
  const answeredByPost: Record<string, number> = {};
  for (const [postKey, rec] of Object.entries(registry.byPost)) answeredByPost[postKey] = rec.sent;
  for (const src of [igResult.answeredByPost, fbResult.answeredByPost]) {
    for (const [postKey, n] of Object.entries(src)) {
      answeredByPost[postKey] = Math.max(answeredByPost[postKey] || 0, n);
    }
  }

  const { selected: pending, skipped, deferred } = selectCandidates(allPending, answeredByPost, {
    perPostCap,
    maxCandidates: MAX_REPLIES * 2,
  });

  console.log(
    `[Comentarios] Revisados ${totalPostsChecked} posts con comentarios, ${allPending.length} pendientes, ` +
      `${pending.length} candidatos (tope ${perPostCap}/Reel), ${skipped.length} spam/duplicados, ${deferred} fuera por tope/lote` +
      (shadow ? ' [SOMBRA]' : '')
  );

  if (shadow) {
    for (const c of pending) {
      console.log(
        `[Comentarios][Sombra] respondería ${c.network} post=${c.postKey} autor=${c.author} score=${c.score} ` +
          `yaRespondidas=${answeredByPost[c.postKey] || 0}/${perPostCap}: "${c.text.slice(0, 120)}"`
      );
    }
    return; // Sombra: no envía, no llama a la IA y no marca atendidos.
  }

  // Spam/duplicados quedan atendidos para no reevaluarlos; no consumen cupo.
  for (const c of skipped) {
    if (!registry.ids.includes(c.key)) registry.ids.push(c.key);
  }

  if (!pending.length) {
    if (skipped.length) writeJsonFileAtomic(STORE_PATH, pruneRegistry(registry));
    return;
  }

  const drafts = await draftReplies(pending);
  // Lo que la IA decide no responder se marca como atendido para no evaluarlo otra vez
  pending.forEach((c, i) => {
    if (!drafts.get(i) && !registry.ids.includes(c.key)) registry.ids.push(c.key);
  });
  let sent = 0;
  const sentThisCycleByPost: Record<string, number> = {};
  for (let i = 0; i < pending.length && sent < MAX_REPLIES; i++) {
    const reply = drafts.get(i);
    const c = pending[i];
    if (!reply) continue;
    // Recheck del tope por Reel al enviar (registro + visibles + este ciclo).
    const already = (answeredByPost[c.postKey] || 0) + (sentThisCycleByPost[c.postKey] || 0);
    if (already >= perPostCap) continue;
    const r =
      c.network === 'instagram'
        ? await api('POST', `${GRAPH}/${c.commentId}/replies`, token, { message: reply })
        : await api('POST', `${GRAPH}/${c.commentId}/comments`, token, { message: reply });
    if (r.id) {
      sent++;
      sentThisCycleByPost[c.postKey] = (sentThisCycleByPost[c.postKey] || 0) + 1;
      recordReply(registry, c);
      console.log(
        `[Comentarios] ${c.network}: respondido a ${c.author} (${already + 1}/${perPostCap} en el Reel)`
      );
    } else {
      console.warn(`[Comentarios] ${c.network}: no se pudo responder:`, r.error?.message);
      if (permissionError(r)) break;
    }
  }
  writeJsonFileAtomic(STORE_PATH, pruneRegistry(registry));
  if (sent > 0) {
    console.log(`[Comentarios] ${sent} respuestas enviadas`);
  }
}
