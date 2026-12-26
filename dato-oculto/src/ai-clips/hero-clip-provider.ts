/**
 * Interfaz opcional para generar un plano héroe ocasional con IA gratuita:
 * - Hugging Face ZeroGPU (Wan 2.1 / Wan 2.2)
 * - Modal (créditos gratuitos)
 *
 * DESACTIVADA POR DEFECTO (HERO_CLIP_ENABLED !== 'true').
 * Nunca bloquea el Reel diario: ante cualquier fallo o timeout retorna null y el motor usa el títere 2D.
 */

export type HeroClipBackend = 'huggingface-zerogpu-wan' | 'modal-free';

export interface HeroClipRequest {
  prompt: string;
  durationSec?: number;
  aspectRatio?: '9:16';
  timeoutMs?: number;
}

export interface HeroClipResult {
  backend: HeroClipBackend;
  localVideoPath: string;
  durationSec: number;
}

export interface HeroClipProvider {
  readonly backend: HeroClipBackend;
  isEnabled(): boolean;
  generate(req: HeroClipRequest): Promise<HeroClipResult | null>;
}

export class OptionalHeroClipProvider implements HeroClipProvider {
  readonly backend: HeroClipBackend;

  constructor() {
    this.backend =
      process.env.HERO_CLIP_BACKEND === 'modal-free'
        ? 'modal-free'
        : 'huggingface-zerogpu-wan';
  }

  isEnabled(): boolean {
    return process.env.HERO_CLIP_ENABLED === 'true';
  }

  async generate(req: HeroClipRequest): Promise<HeroClipResult | null> {
    if (!this.isEnabled()) {
      return null;
    }

    const endpoint =
      this.backend === 'modal-free'
        ? process.env.MODAL_WAN_ENDPOINT
        : process.env.HF_ZEROGPU_WAN_ENDPOINT;

    if (!endpoint) {
      console.warn(`[HeroClip] ${this.backend} activado pero sin endpoint configurado; se continúa con animación 2D.`);
      return null;
    }

    try {
      const timeoutMs = req.timeoutMs ?? 45_000;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.HF_TOKEN && this.backend === 'huggingface-zerogpu-wan') {
        headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;
      }
      if (process.env.MODAL_TOKEN && this.backend === 'modal-free') {
        headers.Authorization = `Bearer ${process.env.MODAL_TOKEN}`;
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: req.prompt,
          duration_sec: req.durationSec ?? 3,
          aspect_ratio: req.aspectRatio ?? '9:16',
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        console.warn(`[HeroClip] ${this.backend} respondió HTTP ${res.status}; respaldo 2D activado.`);
        return null;
      }

      const data = (await res.json()) as { localVideoPath?: string; durationSec?: number };
      if (!data.localVideoPath) return null;

      return {
        backend: this.backend,
        localVideoPath: data.localVideoPath,
        durationSec: data.durationSec ?? 3,
      };
    } catch (err: any) {
      console.warn(`[HeroClip] Error no bloqueante (${err?.message}); se continúa con animación 2D.`);
      return null;
    }
  }
}
