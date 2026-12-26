import fs from 'fs';
import path from 'path';
import type { VerificationResult, VerifiedFact } from './types.js';

/**
 * Flujo anti-invención:
 * Re-consulta la fuente original y compara valor + año antes de aprobar el guion.
 */
export async function verifyFactBeforeScript(
  original: VerifiedFact,
  refetch: () => Promise<VerifiedFact>,
  toleranceRatio = 0.01
): Promise<VerificationResult> {
  try {
    const rechecked = await refetch();

    if (rechecked.anio !== original.anio) {
      return {
        ok: false,
        reason: `Año inconsistente: original=${original.anio} vs reconsulta=${rechecked.anio}`,
        original,
        rechecked,
      };
    }

    const diff = Math.abs(rechecked.valor - original.valor);
    const maxAllowed = Math.max(0, Math.abs(original.valor) * toleranceRatio);
    if (diff > maxAllowed) {
      return {
        ok: false,
        reason: `Valor inconsistente: original=${original.valor} vs reconsulta=${rechecked.valor}`,
        original,
        rechecked,
      };
    }

    if (!rechecked.url.startsWith('http')) {
      return { ok: false, reason: 'La fuente reconsultada no incluye URL válida', original, rechecked };
    }

    return { ok: true, original, rechecked };
  } catch (err: any) {
    return {
      ok: false,
      reason: `Error al reconsultar la fuente: ${err?.message || String(err)}`,
      original,
    };
  }
}

export interface FactHistoryEntry {
  id: string;
  tema: string;
  fuente: string;
  url: string;
  usedAt: string;
}

/**
 * Registro anti-repetición persistido en disco (storage/dato_oculto_history.json).
 */
export class FactHistoryRegistry {
  constructor(private readonly filePath: string) {}

  private load(): FactHistoryEntry[] {
    if (!fs.existsSync(this.filePath)) return [];
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  private save(entries: FactHistoryEntry[]): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(entries, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  hasUsed(factId: string): boolean {
    return this.load().some((e) => e.id === factId);
  }

  markUsed(fact: VerifiedFact): void {
    const entries = this.load();
    if (entries.some((e) => e.id === fact.id)) return;
    entries.push({
      id: fact.id,
      tema: fact.tema,
      fuente: fact.fuente,
      url: fact.url,
      usedAt: new Date().toISOString(),
    });
    this.save(entries);
  }
}
