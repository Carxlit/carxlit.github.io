import fs from 'fs';
import path from 'path';
import type { LicensedBackgroundFootage, ProcessedNews } from '@/types/news';
import { readJsonFile, writeJsonFileAtomic } from '@/lib/storage/json-store';

/**
 * Fondo de video LICENCIADO para Reels sin video libre del hecho.
 *
 * Reglas duras (no negociables por relevancia):
 *  - Wikimedia Commons sin clave, lista blanca cerrada: CC0, CC BY (sin SA/NC/ND)
 *    y dominio público SOLO con evidencia de obra de gobierno (categorías
 *    PD-USGov/PD US…, NASA/NOAA/USGS, fuerzas armadas de EE. UU., etc.).
 *  - Rechazo automático: NC, ND, SA, GFDL/FAL/GODL/OGL, "Attribution" a secas,
 *    PD sin evidencia de gobierno, PD-ineligible (logos/textos simples),
 *    fair use, licencia en revisión y cualquier licencia desconocida.
 *  - Pexels/Pixabay SOLO si la clave ya existe en el entorno (secrets); sin
 *    clave no se llaman y no se inventa ninguna. No están cableados en el
 *    workflow: activarlos exige que el dueño añada el secret y su mapeo env.
 *  - Es fondo temático genérico, nunca "el video del hecho" ni un clip viral:
 *    se acredita en pantalla como fondo y en el texto de la publicación.
 *  - Anti-repetición: un clip usado por otra noticia en los últimos 30 días
 *    queda fuera. Cada uso se anota en el registro de derechos
 *    (storage/background_footage_history.json, persistido por save-state).
 *  - Fallback: cualquier fallo devuelve null y el Reel sigue como antes
 *    (foto/infografía). Esta función nunca lanza.
 */

export interface BackgroundFootageReport {
  footage: LicensedBackgroundFootage | null;
  queries: string[];
  providersTried: string[];
  considered: number;
  rejectedLicense: number;
  rejectedRecent: number;
  rejectedQuality: number;
}

export interface FindBackgroundFootageOptions {
  historyPath?: string;
  now?: Date;
  /** Anotar el uso en el registro de derechos al elegir (por defecto sí) */
  record?: boolean;
  /** Claves provider:id a excluir además del historial (p. ej. una descarga que falló) */
  excludeKeys?: string[];
  fetchFn?: typeof fetch;
  env?: Record<string, string | undefined>;
  /** Pausa entre llamadas a Commons para no disparar su límite (ms) */
  spacingMs?: number;
}

interface HistoryEntry {
  key: string;
  newsId: string;
  usedAt: string;
  provider: string;
  title: string;
  author: string;
  license: string;
  licenseUrl?: string;
  pageUrl: string;
  query: string;
}

const UA = 'PuntoCiegoBot/1.0 (https://puntociegoglobal.pages.dev; fondo de video licenciado para Reels)';
const RECENT_DAYS = 30;
const HISTORY_KEEP_DAYS = 730;
const HISTORY_LIMIT = 2000;
const MIN_WIDTH = 640;
const MIN_HEIGHT = 360;
const MIN_DURATION = 6;
const MAX_DURATION = 240;
const MAX_BYTES = 90 * 1024 * 1024;

export const backgroundFootageKey = (f: Pick<LicensedBackgroundFootage, 'provider' | 'id'>) => `${f.provider}:${f.id}`;

function historyPath(opts: FindBackgroundFootageOptions): string {
  return (
    opts.historyPath ||
    (opts.env || process.env).BACKGROUND_FOOTAGE_HISTORY_PATH ||
    path.join(process.cwd(), 'storage', 'background_footage_history.json')
  );
}

function loadHistory(opts: FindBackgroundFootageOptions): HistoryEntry[] {
  const raw = readJsonFile<unknown>(historyPath(opts), []);
  return Array.isArray(raw) ? (raw as HistoryEntry[]).filter((e) => e && e.key && e.usedAt) : [];
}

/** Registro de derechos: anota el uso (y poda lo muy viejo). Nunca lanza. */
export function recordBackgroundFootageUse(
  footage: LicensedBackgroundFootage,
  newsId: string,
  opts: FindBackgroundFootageOptions = {}
): void {
  try {
    const now = opts.now || new Date();
    const cutoff = now.getTime() - HISTORY_KEEP_DAYS * 86_400_000;
    const entries = loadHistory(opts).filter((e) => Date.parse(e.usedAt) >= cutoff && !(e.key === backgroundFootageKey(footage) && e.newsId === newsId));
    entries.push({
      key: backgroundFootageKey(footage),
      newsId,
      usedAt: now.toISOString(),
      provider: footage.provider,
      title: footage.title,
      author: footage.author,
      license: footage.license,
      licenseUrl: footage.licenseUrl,
      pageUrl: footage.pageUrl,
      query: footage.query,
    });
    writeJsonFileAtomic(historyPath(opts), entries.slice(-HISTORY_LIMIT));
  } catch (err: any) {
    console.warn('[FondoVideo] No se pudo anotar el registro de derechos:', err?.message);
  }
}

// ── Consultas visuales desde la noticia ─────────────────────────────────────

const norm = (s: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/**
 * Temas visuales (titular en español → búsqueda en inglés, que es como titulan
 * los archivos de Commons). Lo específico primero; la categoría cierra.
 */
const TOPIC_RULES: [RegExp, string[]][] = [
  [/petroleo|crudo|barril|opec|opep|refineria|gasolina|combustible/, ['oil tanker', 'refinery', 'oil pumpjack']],
  [/buque|barco|naval|marina|flota|portaaviones|submarino|bloqueo naval/, ['navy ship', 'warship', 'container ship']],
  [/misil|bombardeo|ataque aereo|dron|guerra|invasion|tropas|ejercito|militar/, ['missile launch', 'soldiers training', 'military helicopter']],
  [/terremoto|sismo|temblor|tsunami/, ['earthquake damage', 'seismograph', 'collapsed building']],
  [/huracan|tormenta tropical|ciclon|tifon/, ['hurricane satellite', 'storm waves', 'heavy rain']],
  [/inundacion|lluvia|desbord|rio crecido|aguacero/, ['flood', 'flooded street', 'heavy rain']],
  [/incendio|fuego|quema|humo|bomberos/, ['wildfire', 'forest fire', 'firefighters']],
  [/sequia|ola de calor|calor extremo|clima|cambio climatico/, ['dry cracked earth', 'drought', 'solar panels']],
  [/deuda|deficit|banco central|inflacion|tasas|interes|bolsa|mercados|acciones|wall street|dolar|euro|finanzas|banco/, ['stock exchange', 'city skyline', 'bank building']],
  [/eleccion|voto|congreso|senado|parlamento|presidente|gobierno|ministro|ley|reforma/, ['parliament', 'voting', 'government building']],
  [/protesta|manifestacion|marcha|huelga|paro|disturbio/, ['protest march', 'crowd street', 'demonstration']],
  [/policia|crimen|asesinato|homicidio|narcotrafico|droga|cartel|captura|arresto|seguridad/, ['police car', 'police patrol', 'prison']],
  [/frontera|migrante|migracion|deportacion|refugiado/, ['border fence', 'border crossing', 'refugee camp']],
  [/salud|hospital|virus|epidemia|pandemia|vacuna|enfermedad|medico/, ['hospital', 'ambulance', 'vaccination']],
  [/inteligencia artificial|\bia\b|chip|semiconductor|tecnologia|internet|datos|robot|software|celular/, ['data center', 'computer circuit', 'robot']],
  [/espacio|nasa|satelite|cohete|luna|marte|astronauta/, ['rocket launch', 'satellite earth', 'space station']],
  [/futbol|mundial|liga|gol|estadio|deporte|olimpic/, ['football stadium', 'stadium crowd', 'soccer']],
  [/avion|aeropuerto|vuelo|aerolinea/, ['airport', 'airplane takeoff', 'airplane wing']],
  [/tren|ferrocarril|metro|transporte|trafico|carretera|puente/, ['city traffic', 'train station', 'highway traffic']],
  [/energia|electricidad|apagon|planta electrica|solar|eolica/, ['power lines', 'wind turbines', 'solar panels']],
  [/agricultura|campo|cosecha|alimento|hambre|precio de los alimentos/, ['farm field', 'harvest', 'wheat field']],
  [/escuela|educacion|universidad|estudiantes/, ['school classroom', 'university campus', 'students']],
  [/vivienda|alquiler|hipoteca|construccion|inmobiliaria/, ['construction site', 'city buildings', 'crane construction']],
  [/mina|mineria|oro|cobre|litio|carbon/, ['open pit mine', 'mining truck', 'gold mine']],
];

const CATEGORY_QUERIES: Record<string, string[]> = {
  'GEOPOLÍTICA': ['city skyline', 'government building', 'container ship'],
  'ECONOMÍA': ['stock exchange', 'city skyline', 'container ship'],
  'POLÍTICA': ['parliament', 'government building', 'city skyline'],
  'SEGURIDAD': ['police car', 'city traffic', 'city skyline'],
  'SOCIEDAD': ['city crowd', 'city traffic', 'city skyline'],
  'DEPORTE': ['football stadium', 'stadium crowd'],
  'SALUD': ['hospital', 'ambulance'],
  'CLIMA': ['storm clouds', 'heavy rain', 'river'],
  'TECNOLOGÍA': ['data center', 'computer circuit', 'city skyline'],
  'ECONOMÍA GLOBAL': ['stock exchange', 'container ship', 'city skyline'],
  'PODER & SOCIEDAD': ['city crowd', 'parliament', 'city skyline'],
  'SEGURIDAD & DEFENSA': ['military helicopter', 'navy ship', 'police car'],
  'TECNOLOGÍA & IA': ['data center', 'computer circuit'],
  mundo: ['city skyline', 'earth from space'],
  tecnologia: ['data center', 'computer circuit'],
  deportes: ['football stadium', 'stadium crowd'],
  economia: ['stock exchange', 'city skyline'],
  seguridad: ['police car', 'city traffic'],
  insolito: ['city skyline', 'ocean waves'],
};

/** Lugares frecuentes con su nombre en inglés para Commons */
const PLACE_QUERIES: [RegExp, string][] = [
  [/venezuela|caracas/, 'Caracas'],
  [/colombia|bogota|medellin/, 'Bogota'],
  [/ucrania|kiev|kyiv/, 'Kyiv'],
  [/rusia|moscu/, 'Moscow'],
  [/gaza|israel|jerusalen/, 'Jerusalem'],
  [/iran|teheran/, 'Tehran'],
  [/china|pekin|beijing/, 'Beijing'],
  [/estados unidos|ee\.? ?uu|washington|nueva york/, 'Washington DC'],
  [/mexico/, 'Mexico City'],
  [/argentina|buenos aires/, 'Buenos Aires'],
  [/chile|santiago/, 'Santiago Chile'],
  [/peru|lima/, 'Lima Peru'],
  [/brasil|brasilia/, 'Brasilia'],
  [/espana|madrid/, 'Madrid'],
  [/europa|union europea|bruselas/, 'Brussels'],
];

/** Consultas visuales ordenadas (específicas → categoría → lugar), máx. 5 */
export function visualQueriesForNews(news: ProcessedNews): string[] {
  const text = norm(
    [news.headline, news.subHeadline, news.originalTitle, news.article?.title, ...(news.article?.tags || [])]
      .filter(Boolean)
      .join(' ')
  );
  const out: string[] = [];
  const push = (q: string) => {
    if (q && !out.includes(q) && out.length < 5) out.push(q);
  };
  for (const [re, queries] of TOPIC_RULES) {
    if (re.test(text)) queries.forEach(push);
    if (out.length >= 3) break;
  }
  const cat = String(news.shadowCategory || news.category || '').toUpperCase();
  (CATEGORY_QUERIES[cat] || CATEGORY_QUERIES[String(news.category || '')] || ['city skyline']).forEach(push);
  for (const [re, q] of PLACE_QUERIES) {
    if (re.test(text)) {
      push(q);
      break;
    }
  }
  return out;
}

// ── Lista blanca de licencias (Commons) ─────────────────────────────────────

export interface CommonsLicenseVerdict {
  allowed: boolean;
  /** Etiqueta normalizada para crédito/registro (CC0, CC BY 4.0, Dominio público…) */
  license: string;
  reason: string;
}

const stripHtml = (s: string) =>
  String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Evidencia de obra de gobierno federal de EE. UU. (dominio público real) */
const GOV_PD_EVIDENCE =
  /\bPD[- ]US(Gov| Coast Guard| Navy| Army| Air Force| Marines| NOAA| NASA| USGS| CDC| NIH| FEMA| DOE| DOI| DOT| EPA| Military| Federal| Congress| Capitol| White House| DOS| DOD)?\b|PD-USGov|United States (Coast Guard|Navy|Army|Air Force|Marine Corps|Department|Federal)|U\.?S\.? (Department of|Coast Guard|Navy|Army|Air Force|Marine Corps|Geological Survey|Fish and Wildlife)|Department of (Defense|War|Energy|the Interior|Homeland Security)|Federal Bureau of Investigation|National Aeronautics and Space Administration|\bNASA\b|\bNOAA\b|\bUSGS\b|White House|Centers for Disease Control/i;

/**
 * Veredicto de licencia de un archivo de Commons a partir de su extmetadata
 * y categorías. Lista blanca cerrada; todo lo demás se rechaza con motivo.
 */
export function classifyCommonsLicense(input: {
  licenseShortName?: string;
  license?: string;
  usageTerms?: string;
  categories?: string[];
  artist?: string;
  credit?: string;
  description?: string;
}): CommonsLicenseVerdict {
  const short = stripHtml(input.licenseShortName || '');
  const code = stripHtml(input.license || '').toLowerCase();
  const haystack = [short, code, input.usageTerms || '', ...(input.categories || [])].join(' ; ');

  if (/PD-ineligible|ineligible for copyright/i.test(haystack))
    return { allowed: false, license: short || code, reason: 'PD-ineligible (logo/texto simple, riesgo de marca)' };
  if (/license review needed|non-free|fair use|copyright violation|deletion/i.test(haystack))
    return { allowed: false, license: short || code, reason: 'licencia en revisión o no libre' };
  if (/(^|[- ])nc([-/ ]|$)|noncommercial|non-commercial/i.test(`${code} ${short}`))
    return { allowed: false, license: short || code, reason: 'NC (no comercial)' };
  if (/(^|[- ])nd([-/ ]|$)|no derivatives|noderivs/i.test(`${code} ${short}`))
    return { allowed: false, license: short || code, reason: 'ND (sin obras derivadas)' };
  if (/(^|[- ])sa([-/ ]|$)|share alike|sharealike/i.test(`${code} ${short}`))
    return { allowed: false, license: short || code, reason: 'SA (compartir igual)' };

  if (code === 'cc0' || /^CC0$/i.test(short)) return { allowed: true, license: 'CC0', reason: 'CC0' };

  const byCode = code.match(/^cc-by(?:-(\d(?:\.\d)?))?$/);
  const byShort = short.match(/^CC BY(?: (\d(?:\.\d)?))?$/i);
  if (byCode || byShort) {
    const version = (byCode && byCode[1]) || (byShort && byShort[1]) || '';
    return { allowed: true, license: `CC BY${version ? ` ${version}` : ''}`, reason: 'CC BY sin SA/NC/ND' };
  }

  const isPd = code === 'pd' || code.startsWith('pd-') || /^public domain$/i.test(short) || /^PD\b/.test(short);
  if (isPd) {
    const evidence = [haystack, input.artist || '', input.credit || '', input.description || ''].join(' ; ');
    if (GOV_PD_EVIDENCE.test(evidence))
      return { allowed: true, license: 'Dominio público (gobierno de EE. UU.)', reason: 'PD con evidencia de gobierno' };
    return { allowed: false, license: short || code, reason: 'PD sin evidencia de gobierno' };
  }

  return { allowed: false, license: short || code || 'desconocida', reason: 'fuera de la lista blanca' };
}

// ── Candidatos ───────────────────────────────────────────────────────────────

interface Candidate extends LicensedBackgroundFootage {
  score: number;
}

const BAD_TITLE =
  /\b(logo|diagram|chart|map of|cartoon|slideshow|presentation|screen ?cast|gameplay|trailer|music video|advertisement|commercial|episode|webcam|press conference|interview|speech|talking head)\b/i;
const ANIMATION_TITLE = /\b(animation|animated)\b/i;
const SATELLITE_OK = /\b(satellite|hurricane|storm|goes|noaa|nasa)\b/i;

function qualityOk(c: { title: string; width: number; height: number; durationSeconds?: number; sizeBytes?: number }): boolean {
  if (BAD_TITLE.test(c.title)) return false;
  if (ANIMATION_TITLE.test(c.title) && !SATELLITE_OK.test(c.title)) return false;
  if (!c.width || !c.height) return false;
  if (Math.max(c.width, c.height) < MIN_WIDTH || Math.min(c.width, c.height) < MIN_HEIGHT) return false;
  if (c.durationSeconds !== undefined && (c.durationSeconds < MIN_DURATION || c.durationSeconds > MAX_DURATION)) return false;
  if (c.sizeBytes !== undefined && c.sizeBytes > MAX_BYTES) return false;
  return true;
}

/** Variación determinista por noticia: misma consulta, clips distintos según la historia */
function jitter(seed: string, key: string): number {
  let h = 7;
  const s = `${seed}|${key}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

function scoreCandidate(c: LicensedBackgroundFootage, queryIndex: number, seed: string): number {
  let score = 100 - queryIndex * 22;
  const px = c.width * c.height;
  score += px >= 1920 * 1080 ? 14 : px >= 1280 * 720 ? 10 : px >= 854 * 480 ? 4 : 0;
  if (c.height > c.width) score += 10; // vertical: llena el Reel sin recorte
  const d = c.durationSeconds || 0;
  score += d >= 15 && d <= 90 ? 10 : d >= 8 ? 4 : 0;
  if (/^CC0|Dominio/.test(c.license)) score += 5;
  score += jitter(seed, backgroundFootageKey(c)) * 26; // variación anti-repetición entre noticias
  return score;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function commonsCandidates(
  query: string,
  queryIndex: number,
  seed: string,
  fetchFn: typeof fetch,
  report: BackgroundFootageReport
): Promise<Candidate[]> {
  // intitle: es la sintaxis que de verdad devuelve video en Commons
  // ("flood filetype:video" a secas devuelve 0 con frecuencia).
  const search = query
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `intitle:${w}`)
    .join(' ');
  const url =
    'https://commons.wikimedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      format: 'json',
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '20',
      gsrsearch: `${search} filetype:video`,
      prop: 'imageinfo|categories',
      iiprop: 'url|size|mime|extmetadata',
      cllimit: '50',
    }).toString();
  const res = await fetchFn(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Commons HTTP ${res.status}`);
  const data: any = await res.json();
  const pages: any[] = Object.values(data?.query?.pages || {}).sort((a: any, b: any) => (a.index || 0) - (b.index || 0));
  const out: Candidate[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info || !/^(video\/|application\/ogg)/.test(info.mime || '')) continue;
    report.considered++;
    const meta = info.extmetadata || {};
    const categories = (p.categories || []).map((c: any) => String(c.title || '').replace(/^Category:/, ''));
    const artist = stripHtml(meta.Attribution?.value || meta.Artist?.value || '');
    const verdict = classifyCommonsLicense({
      licenseShortName: meta.LicenseShortName?.value,
      license: meta.License?.value,
      usageTerms: meta.UsageTerms?.value,
      categories,
      artist,
      credit: stripHtml(meta.Credit?.value || ''),
      description: stripHtml(meta.ImageDescription?.value || ''),
    });
    if (!verdict.allowed) {
      report.rejectedLicense++;
      continue;
    }
    // Autor acreditable y legible en pantalla: una URL de canal se acorta a su nombre
    const readableArtist = artist
      .replace(/https?:\/\/(www\.)?youtube\.com\/(user\/|@)?/i, '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanAuthor = readableArtist && !/unknown|null|own work/i.test(readableArtist) ? readableArtist.slice(0, 80) : '';
    if (/^CC BY/.test(verdict.license) && !cleanAuthor) {
      report.rejectedLicense++; // CC BY sin autor acreditable no se puede usar
      continue;
    }
    const title = String(p.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '');
    const footage: LicensedBackgroundFootage = {
      provider: 'wikimedia',
      id: String(p.pageid || title),
      title,
      url: info.url,
      pageUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}`,
      author: cleanAuthor || 'Wikimedia Commons',
      license: verdict.license,
      licenseUrl: stripHtml(meta.LicenseUrl?.value || '') || undefined,
      width: info.width || 0,
      height: info.height || 0,
      durationSeconds: typeof info.duration === 'number' ? info.duration : undefined,
      mime: info.mime,
      query,
      retrievedAt: new Date().toISOString(),
    };
    if (!qualityOk({ title, width: footage.width, height: footage.height, durationSeconds: footage.durationSeconds, sizeBytes: info.size })) {
      report.rejectedQuality++;
      continue;
    }
    out.push({ ...footage, score: scoreCandidate(footage, queryIndex, seed) });
  }
  return out;
}

// ── Pexels / Pixabay: solo con clave ya existente en el entorno ─────────────

async function pexelsCandidates(
  query: string,
  queryIndex: number,
  seed: string,
  key: string,
  fetchFn: typeof fetch,
  report: BackgroundFootageReport
): Promise<Candidate[]> {
  const url =
    'https://api.pexels.com/videos/search?' +
    new URLSearchParams({ query, per_page: '15', size: 'medium' }).toString();
  const res = await fetchFn(url, { headers: { Authorization: key, 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Pexels HTTP ${res.status}`);
  const data: any = await res.json();
  const out: Candidate[] = [];
  for (const v of data?.videos || []) {
    report.considered++;
    const files = (v.video_files || [])
      .filter((f: any) => f.file_type === 'video/mp4' && f.width >= MIN_WIDTH && f.width <= 1600)
      .sort((a: any, b: any) => Math.abs(a.width - 1280) - Math.abs(b.width - 1280));
    const file = files[0];
    if (!file) {
      report.rejectedQuality++;
      continue;
    }
    const footage: LicensedBackgroundFootage = {
      provider: 'pexels',
      id: String(v.id),
      title: `Video de fondo (${query})`,
      url: file.link,
      pageUrl: v.url,
      author: String(v.user?.name || 'Pexels').slice(0, 80),
      license: 'Pexels License',
      licenseUrl: 'https://www.pexels.com/license/',
      width: file.width,
      height: file.height,
      durationSeconds: typeof v.duration === 'number' ? v.duration : undefined,
      mime: 'video/mp4',
      query,
      retrievedAt: new Date().toISOString(),
    };
    if (!qualityOk({ title: footage.title, width: footage.width, height: footage.height, durationSeconds: footage.durationSeconds })) {
      report.rejectedQuality++;
      continue;
    }
    out.push({ ...footage, score: scoreCandidate(footage, queryIndex, seed) });
  }
  return out;
}

async function pixabayCandidates(
  query: string,
  queryIndex: number,
  seed: string,
  key: string,
  fetchFn: typeof fetch,
  report: BackgroundFootageReport
): Promise<Candidate[]> {
  const url =
    'https://pixabay.com/api/videos/?' +
    new URLSearchParams({ key, q: query, per_page: '20', safesearch: 'true' }).toString();
  const res = await fetchFn(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Pixabay HTTP ${res.status}`);
  const data: any = await res.json();
  const out: Candidate[] = [];
  for (const v of data?.hits || []) {
    report.considered++;
    const variants = [v.videos?.medium, v.videos?.large, v.videos?.small].filter((x: any) => x?.url && x.width >= MIN_WIDTH);
    const file = variants[0];
    if (!file) {
      report.rejectedQuality++;
      continue;
    }
    const footage: LicensedBackgroundFootage = {
      provider: 'pixabay',
      id: String(v.id),
      title: String(v.tags || `Video de fondo (${query})`).slice(0, 120),
      url: file.url,
      pageUrl: v.pageURL,
      author: String(v.user || 'Pixabay').slice(0, 80),
      license: 'Pixabay Content License',
      licenseUrl: 'https://pixabay.com/service/license-summary/',
      width: file.width,
      height: file.height,
      durationSeconds: typeof v.duration === 'number' ? v.duration : undefined,
      mime: 'video/mp4',
      query,
      retrievedAt: new Date().toISOString(),
    };
    if (!qualityOk({ title: footage.title, width: footage.width, height: footage.height, durationSeconds: footage.durationSeconds, sizeBytes: file.size })) {
      report.rejectedQuality++;
      continue;
    }
    out.push({ ...footage, score: scoreCandidate(footage, queryIndex, seed) });
  }
  return out;
}

// ── Búsqueda principal ───────────────────────────────────────────────────────

/**
 * Busca un fondo licenciado para la noticia. Devuelve el informe completo
 * (para pruebas/auditoría); `footage` es null si nada pasa los filtros.
 */
export async function searchBackgroundFootage(
  news: ProcessedNews,
  opts: FindBackgroundFootageOptions = {}
): Promise<BackgroundFootageReport> {
  const report: BackgroundFootageReport = {
    footage: null,
    queries: visualQueriesForNews(news),
    providersTried: [],
    considered: 0,
    rejectedLicense: 0,
    rejectedRecent: 0,
    rejectedQuality: 0,
  };
  try {
    const env = opts.env || process.env;
    const fetchFn = opts.fetchFn || fetch;
    const now = opts.now || new Date();
    const seed = news.id || news.originalUrl || news.headline;
    const recentCutoff = now.getTime() - RECENT_DAYS * 86_400_000;
    const recentKeys = new Set(
      loadHistory(opts)
        .filter((e) => Date.parse(e.usedAt) >= recentCutoff && e.newsId !== news.id)
        .map((e) => e.key)
    );
    (opts.excludeKeys || []).forEach((k) => recentKeys.add(k));

    const pool: Candidate[] = [];
    const seen = new Set<string>();
    const addAll = (candidates: Candidate[]) => {
      for (const c of candidates) {
        const key = backgroundFootageKey(c);
        if (seen.has(key)) continue;
        seen.add(key);
        if (recentKeys.has(key)) {
          report.rejectedRecent++;
          continue;
        }
        pool.push(c);
      }
    };

    // 1) Wikimedia Commons (sin clave), consultas en orden hasta tener donde elegir
    report.providersTried.push('wikimedia');
    for (let i = 0; i < report.queries.length && pool.length < 8; i++) {
      if (i > 0) await sleep(opts.spacingMs ?? 1100);
      try {
        addAll(await commonsCandidates(report.queries[i], i, seed, fetchFn, report));
      } catch (err: any) {
        console.warn(`[FondoVideo] Commons "${report.queries[i]}": ${err?.message}`);
        if (/HTTP 429/.test(String(err?.message))) break; // límite: no insistir
      }
    }

    // 2) Solo si ya existe clave en secrets/entorno (nunca se revela ni se crea)
    if (pool.length < 3 && env.PEXELS_API_KEY) {
      report.providersTried.push('pexels');
      for (let i = 0; i < Math.min(2, report.queries.length) && pool.length < 8; i++) {
        try {
          addAll(await pexelsCandidates(report.queries[i], i, seed, env.PEXELS_API_KEY, fetchFn, report));
        } catch (err: any) {
          console.warn(`[FondoVideo] Pexels "${report.queries[i]}": ${err?.message}`);
          break;
        }
      }
    }
    if (pool.length < 3 && env.PIXABAY_API_KEY) {
      report.providersTried.push('pixabay');
      for (let i = 0; i < Math.min(2, report.queries.length) && pool.length < 8; i++) {
        try {
          addAll(await pixabayCandidates(report.queries[i], i, seed, env.PIXABAY_API_KEY, fetchFn, report));
        } catch (err: any) {
          console.warn(`[FondoVideo] Pixabay "${report.queries[i]}": ${err?.message}`);
          break;
        }
      }
    }

    pool.sort((a, b) => b.score - a.score);
    const chosen = pool[0];
    if (!chosen) return report;
    const { score: _score, ...footage } = chosen;
    report.footage = footage;
    if (opts.record !== false) recordBackgroundFootageUse(footage, news.id, opts);
    console.log(
      `[FondoVideo] Fondo elegido (${footage.provider}, ${footage.license}, "${footage.query}"): ${footage.title} — ${footage.author}`
    );
    return report;
  } catch (err: any) {
    console.warn('[FondoVideo] Sin fondo licenciado (fallback a foto):', err?.message);
    report.footage = null;
    return report;
  }
}

/** Fondo licenciado o null. Nunca lanza: null = el Reel sigue como antes. */
export async function findBackgroundFootage(
  news: ProcessedNews,
  opts: FindBackgroundFootageOptions = {}
): Promise<LicensedBackgroundFootage | null> {
  return (await searchBackgroundFootage(news, opts)).footage;
}

/**
 * Crédito corto autor · licencia · origen. La pantalla lo presenta como
 * "🎥 Video de fondo: …" (variante backgroundFootage de reel-generator):
 * queda claro que es fondo temático, no el hecho.
 */
export function backgroundFootageCredit(footage: LicensedBackgroundFootage): string {
  const origin = footage.provider === 'wikimedia' ? 'Wikimedia Commons' : footage.provider === 'pexels' ? 'Pexels' : 'Pixabay';
  return `${footage.author} · ${footage.license} · ${origin}`;
}

const ALLOWED_DOWNLOAD_HOSTS = new Set(['upload.wikimedia.org', 'videos.pexels.com', 'cdn.pixabay.com']);
const EXT_BY_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogv',
  'application/ogg': 'ogv',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
};

/**
 * Descarga el fondo a `workDir` con tope de tamaño y host en lista blanca.
 * Lanza si falla: el llamador cae al Reel con foto (fallback).
 */
export async function downloadBackgroundFootage(
  footage: LicensedBackgroundFootage,
  workDir: string,
  opts: { fetchFn?: typeof fetch } = {}
): Promise<string> {
  const url = new URL(footage.url);
  if (url.protocol !== 'https:' || !ALLOWED_DOWNLOAD_HOSTS.has(url.hostname))
    throw new Error(`host de fondo no permitido: ${url.hostname}`);
  const fetchFn = opts.fetchFn || fetch;
  const res = await fetchFn(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok || !res.body) throw new Error(`descarga de fondo HTTP ${res.status}`);
  const ext = EXT_BY_MIME[footage.mime || ''] || (url.pathname.match(/\.([a-z0-9]{2,4})$/i)?.[1] || 'mp4').toLowerCase();
  const file = path.join(workDir, `fondo.${ext}`);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.length;
    if (total > MAX_BYTES) throw new Error('fondo demasiado grande');
    chunks.push(Buffer.from(chunk));
  }
  if (total < 50_000) throw new Error('fondo demasiado pequeño (¿error de descarga?)');
  fs.writeFileSync(file, Buffer.concat(chunks));
  return file;
}
