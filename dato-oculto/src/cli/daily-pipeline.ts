import fs from 'fs';
import path from 'path';
import { renderReel } from '../engine/video-pipeline.js';
import {
  dispatchDatoOcultoQueue,
  enqueueDatoOcultoReel,
  evaluateDatoOcultoGate,
  loadDatoOcultoQueue,
} from '../integration/queue-adapter.js';
import { parseReelScript } from '../parser/scene-parser.js';

const QUEUE_PATH = path.resolve(process.env.DATO_OCULTO_QUEUE_PATH || 'storage/dato_oculto_queue.json');

async function main() {
  const mode = process.argv[2] || 'produce';

  if (mode === 'produce') {
    const scriptPath = path.resolve(process.argv[3] || 'examples/cleopatra-iphone.json');
    const raw = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));
    const script = parseReelScript(raw);
    const outDir = path.resolve('output', script.id);

    const rendered = await renderReel(script, outDir);
    const queued = enqueueDatoOcultoReel({
      queuePath: QUEUE_PATH,
      script,
      videoPath: rendered.videoPath,
      coverPath: rendered.coverPath,
      captionPath: rendered.captionPath,
    });

    console.log(
      `[DatoOculto] Encolado: ${queued.id} (approvalStatus=${queued.approvalStatus}, status=${queued.status})`
    );
    return;
  }

  if (mode === 'dispatch') {
    const queue = loadDatoOcultoQueue(QUEUE_PATH);
    const next = queue.find((q) => q.status === 'queued');
    if (!next) {
      console.log('[DatoOculto] Cola vacía.');
      return;
    }

    const preview = evaluateDatoOcultoGate(next, queue);
    if (preview.action !== 'publish') {
      console.log(`[DatoOculto] Sin publicar: ${preview.reason}`);
      return;
    }

    // Al montarse dentro de Carxlit/carxlit.github.io, importar publishInstagramReel de extra-publishers.ts
    const extraPublishersPath = path.resolve(process.cwd(), 'src/lib/news/extra-publishers.ts');
    if (!fs.existsSync(extraPublishersPath)) {
      console.log(
        '[DatoOculto] Modo standalone: extra-publishers.ts no está montado aún. Lee README.md para montarlo en Carxlit/carxlit.github.io.'
      );
      return;
    }

    const mod = await import(extraPublishersPath);
    const result = await dispatchDatoOcultoQueue({
      queuePath: QUEUE_PATH,
      publishInstagramReel: mod.publishInstagramReel,
    });
    console.log('[DatoOculto] Resultado dispatch:', JSON.stringify(result, null, 2));
    return;
  }

  console.error('Uso: tsx src/cli/daily-pipeline.ts <produce|dispatch> [ruta-guion.json]');
  process.exit(1);
}

main().catch((err) => {
  console.error('[DatoOculto] Error:', err);
  process.exit(1);
});
