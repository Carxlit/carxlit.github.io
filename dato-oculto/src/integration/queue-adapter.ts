import fs from 'fs';
import path from 'path';
import { IDENTITY } from '../config/identity.js';
import type { ParsedReelScript } from '../parser/scene-parser.js';

/**
 * Adaptador de integración con el repositorio del bot (Carxlit/carxlit.github.io):
 * - Reutiliza la lógica de `queue-dispatcher.ts`:
 *     • Puerta horaria 18:00–21:00 (America/Bogota)
 *     • Cupo diario estricto: 1 Reel/día
 *     • Deduplicación por id/caption
 * - Reutiliza `publishInstagramReel` de `src/lib/news/extra-publishers.ts` apuntando a @datooculto.global.
 * - Compuerta de aprobación de Carlos: al inicio todo entra como `pending_carlos` (en cola, SIN publicar).
 *   La publicación automática solo se activa tras su palabra (`DATO_OCULTO_AUTO_PUBLISH=true`).
 */

export type ApprovalStatus = 'pending_carlos' | 'approved' | 'rejected';
export type QueueStatus = 'queued' | 'published' | 'failed';

export interface DatoOcultoQueueItem {
  id: string;
  scriptId: string;
  titulo: string;
  cifraHeroe: string;
  fuenteNombre: string;
  fuenteUrl: string;
  videoPath: string;
  coverPath: string;
  captionPath: string;
  captionText: string;
  targetHandle: string;
  approvalStatus: ApprovalStatus;
  status: QueueStatus;
  createdAt: string;
  publishedAt?: string;
  mediaId?: string;
  permalink?: string;
  lastError?: string;
}

export interface DispatchGateDecision {
  action: 'publish' | 'wait_approval' | 'defer_window' | 'skip_cap' | 'skip_duplicate';
  reason: string;
}

const IG_WINDOW_START_HOUR = 18; // Bogotá
const IG_WINDOW_END_HOUR = 21; // Bogotá
const DAILY_CAP = 1; // Solo 1 Reel diario

export function bogotaTimeParts(date: Date = new Date()): { hour: number; dateKey: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bogota',
    hour: 'numeric',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return {
    hour: Number(get('hour')) % 24,
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

export function loadDatoOcultoQueue(queuePath: string): DatoOcultoQueueItem[] {
  if (!fs.existsSync(queuePath)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveDatoOcultoQueue(queuePath: string, items: DatoOcultoQueueItem[]): void {
  fs.mkdirSync(path.dirname(queuePath), { recursive: true });
  const tmp = `${queuePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
  fs.renameSync(tmp, queuePath);
}

/**
 * Encola un Reel renderizado. Por defecto entra en estado `pending_carlos`
 * hasta que Carlos apruebe o habilite `DATO_OCULTO_AUTO_PUBLISH=true`.
 */
export function enqueueDatoOcultoReel(params: {
  queuePath: string;
  script: ParsedReelScript;
  videoPath: string;
  coverPath: string;
  captionPath: string;
}): DatoOcultoQueueItem {
  const queue = loadDatoOcultoQueue(params.queuePath);
  const existing = queue.find((q) => q.scriptId === params.script.id);
  if (existing) return existing;

  const autoPublish = process.env.DATO_OCULTO_AUTO_PUBLISH === 'true';
  const captionText = fs.existsSync(params.captionPath)
    ? fs.readFileSync(params.captionPath, 'utf8')
    : params.script.titulo;

  const item: DatoOcultoQueueItem = {
    id: `do-${Date.now()}-${params.script.id}`,
    scriptId: params.script.id,
    titulo: params.script.titulo,
    cifraHeroe: params.script.cifraHeroe,
    fuenteNombre: params.script.fuente.nombre,
    fuenteUrl: params.script.fuente.url,
    videoPath: params.videoPath,
    coverPath: params.coverPath,
    captionPath: params.captionPath,
    captionText,
    targetHandle: IDENTITY.handle,
    approvalStatus: autoPublish ? 'approved' : 'pending_carlos',
    status: 'queued',
    createdAt: new Date().toISOString(),
  };

  queue.push(item);
  saveDatoOcultoQueue(params.queuePath, queue);
  return item;
}

/**
 * Evalúa las reglas de publicación (aprobación de Carlos, dedupe, cupo 1/día y franja 18:00–21:00 Bogotá).
 */
export function evaluateDatoOcultoGate(
  item: DatoOcultoQueueItem,
  queue: DatoOcultoQueueItem[],
  now: Date = new Date()
): DispatchGateDecision {
  const autoPublish = process.env.DATO_OCULTO_AUTO_PUBLISH === 'true';

  if (item.approvalStatus !== 'approved' && !autoPublish) {
    return {
      action: 'wait_approval',
      reason: 'En cola esperando aprobación explícita de Carlos (approvalStatus=pending_carlos).',
    };
  }

  const alreadyPublishedSame = queue.some(
    (q) => q.id !== item.id && q.scriptId === item.scriptId && q.status === 'published'
  );
  if (alreadyPublishedSame) {
    return {
      action: 'skip_duplicate',
      reason: `Dedupe: el guion ${item.scriptId} ya fue publicado en ${IDENTITY.handle}.`,
    };
  }

  const { hour, dateKey: today } = bogotaTimeParts(now);
  const publishedToday = queue.filter((q) => {
    if (q.status !== 'published' || !q.publishedAt) return false;
    return bogotaTimeParts(new Date(q.publishedAt)).dateKey === today;
  }).length;

  if (publishedToday >= DAILY_CAP) {
    return {
      action: 'skip_cap',
      reason: `Cupo diario alcanzado (${DAILY_CAP} Reel/día en ${IDENTITY.handle}).`,
    };
  }

  const inWindow = hour >= IG_WINDOW_START_HOUR && hour < IG_WINDOW_END_HOUR;
  if (!inWindow) {
    return {
      action: 'defer_window',
      reason: `Fuera de franja 18:00–21:00 Bogotá (hora actual: ${hour}:00). Se mantiene en cola.`,
    };
  }

  return { action: 'publish', reason: 'Aprobado y dentro de franja horaria + cupo diario.' };
}

/**
 * Firma compatible con `publishInstagramReel` de `Carxlit/carxlit.github.io/src/lib/news/extra-publishers.ts`.
 */
export type PublishInstagramReelFn = (
  news: {
    headline: string;
    subHeadline?: string;
    blueskyPost?: string;
    instagramCaption?: string;
    article?: { slug: string };
  },
  pageToken: string,
  videoPath: string,
  opts?: { cover?: boolean }
) => Promise<{ success: boolean; mediaId?: string; permalink?: string; error?: string }>;

/**
 * Despacha como máximo 1 Reel aprobado de la cola usando `publishInstagramReel` de `extra-publishers`.
 */
export async function dispatchDatoOcultoQueue(params: {
  queuePath: string;
  publishInstagramReel: PublishInstagramReelFn;
  now?: Date;
}): Promise<{ dispatched: boolean; decision: DispatchGateDecision; item?: DatoOcultoQueueItem }> {
  const queue = loadDatoOcultoQueue(params.queuePath);
  const next = queue.find((q) => q.status === 'queued');
  if (!next) {
    return {
      dispatched: false,
      decision: { action: 'wait_approval', reason: 'No hay Reels pendientes en la cola.' },
    };
  }

  const decision = evaluateDatoOcultoGate(next, queue, params.now);
  if (decision.action !== 'publish') {
    console.log(`[DatoOcultoDispatcher] ${decision.reason}`);
    return { dispatched: false, decision, item: next };
  }

  const igUserId = (process.env.DATO_OCULTO_IG_USER_ID || '').trim();
  const igToken = (process.env.DATO_OCULTO_IG_ACCESS_TOKEN || '').trim();
  if (!igUserId || !igToken) {
    return {
      dispatched: false,
      decision: {
        action: 'wait_approval',
        reason: 'Faltan DATO_OCULTO_IG_USER_ID o DATO_OCULTO_IG_ACCESS_TOKEN en entorno.',
      },
      item: next,
    };
  }

  // Inyectar temporalmente INSTAGRAM_USER_ID para reutilizar extra-publishers sin tocar Punto Ciego
  const prevIgUser = process.env.INSTAGRAM_USER_ID;
  process.env.INSTAGRAM_USER_ID = igUserId;

  try {
    const res = await params.publishInstagramReel(
      {
        headline: next.titulo,
        subHeadline: next.cifraHeroe,
        blueskyPost: next.captionText,
        instagramCaption: next.captionText,
      },
      igToken,
      next.videoPath,
      { cover: true }
    );

    if (res.success) {
      next.status = 'published';
      next.publishedAt = new Date().toISOString();
      next.mediaId = res.mediaId;
      next.permalink = res.permalink;
      saveDatoOcultoQueue(params.queuePath, queue);
      return { dispatched: true, decision, item: next };
    }

    next.status = 'failed';
    next.lastError = res.error || 'Error desconocido al publicar Reel';
    saveDatoOcultoQueue(params.queuePath, queue);
    return { dispatched: false, decision, item: next };
  } finally {
    if (prevIgUser === undefined) delete process.env.INSTAGRAM_USER_ID;
    else process.env.INSTAGRAM_USER_ID = prevIgUser;
  }
}
