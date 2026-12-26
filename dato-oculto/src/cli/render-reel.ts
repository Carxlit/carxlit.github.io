import { Resvg } from '@resvg/resvg-js';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { resolveFfmpegPath } from '../audio/ffmpeg-locator.js';
import { renderCoverSvg } from '../engine/frame-renderer.js';
import { buildCaptionText, renderReel } from '../engine/video-pipeline.js';
import { parseReelScript } from '../parser/scene-parser.js';

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';
      args[key] = val;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputPath = args.input;
  if (!inputPath) {
    console.error('Uso: tsx src/cli/render-reel.ts --input <guion.json> [--output <carpeta>] [--cover-only]');
    process.exit(1);
  }

  const rawJson = JSON.parse(fs.readFileSync(path.resolve(inputPath), 'utf8'));
  const script = parseReelScript(rawJson);
  const outputDir = path.resolve(args.output || path.join('output', script.id));

  if (args['cover-only'] === 'true') {
    fs.mkdirSync(outputDir, { recursive: true });
    const coverPng = path.join(outputDir, '.cover.tmp.png');
    const coverJpg = path.join(outputDir, 'cover.jpg');
    const png = new Resvg(renderCoverSvg(script), {
      fitTo: { mode: 'width', value: 1080 },
      font: { loadSystemFonts: true },
    }).render().asPng();
    fs.writeFileSync(coverPng, png);
    execFileSync(resolveFfmpegPath(), ['-y', '-v', 'error', '-i', coverPng, '-q:v', '2', coverJpg], {
      stdio: 'ignore',
    });
    fs.unlinkSync(coverPng);
    fs.writeFileSync(path.join(outputDir, 'caption.txt'), buildCaptionText(script), 'utf8');
    console.log(`[DatoOculto] Portada actualizada -> ${coverJpg}`);
    return;
  }

  const result = await renderReel(script, outputDir);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error('[DatoOculto] Error al renderizar:', err);
  process.exit(1);
});
