import { Resvg } from '@resvg/resvg-js';
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { synthesizeNarration } from '../audio/edge-tts.js';
import { resolveFfmpegPath } from '../audio/ffmpeg-locator.js';
import { IDENTITY } from '../config/identity.js';
import type { ParsedReelScript } from '../parser/scene-parser.js';
import { renderCoverSvg, renderFrameSvg } from './frame-renderer.js';

export interface RenderReelResult {
  videoPath: string;
  coverPath: string;
  captionPath: string;
  durationSec: number;
  totalFrames: number;
  renderElapsedSec: number;
}

/**
 * Construye el caption.txt listo para Instagram (@datooculto.global),
 * incluyendo dato verificado, pregunta binaria, fuente con URL y cierre de marca.
 */
export function buildCaptionText(script: ParsedReelScript): string {
  const defaultTags = ['#DatoOculto', '#Curiosidades', '#DatosCuriosos', '#Historia', '#SabiasQue'];
  const tags = (script.hashtags && script.hashtags.length > 0 ? script.hashtags : defaultTags)
    .map((t) => (t.startsWith('#') ? t : `#${t}`))
    .join(' ');

  const lines = [
    `${script.cifraHeroe} — ${script.titulo}`,
    '',
    script.preguntaBinaria ? `${script.preguntaBinaria} Te leo abajo.` : '¿Lo sabías o te sorprendió? Te leo abajo.',
    '',
    `Fuente verificada: ${script.fuente.nombre} (${script.fuente.anio})`,
    script.fuente.url,
    '',
    `${IDENTITY.closingLine} · ${IDENTITY.handle}`,
    '',
    tags,
  ];

  return lines.join('\n');
}

/**
 * Resuelve archivos TTF locales (Windows o Ubuntu GitHub Actions) para evitar
 * escanear cientos de fuentes del sistema en cada fotograma (~15x más rápido).
 */
function resolveFontOptions(): { loadSystemFonts: boolean; fontFiles?: string[]; defaultFontFamily?: string } {
  const candidates = [
    // Windows
    'C:/Windows/Fonts/ariblk.ttf',
    'C:/Windows/Fonts/arialbd.ttf',
    'C:/Windows/Fonts/arial.ttf',
    // Linux (Ubuntu GitHub Actions con fonts-dejavu-core / fonts-liberation)
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  ];

  const found = candidates.filter((p) => fs.existsSync(p));
  if (found.length > 0) {
    return {
      loadSystemFonts: false,
      fontFiles: found,
      defaultFontFamily: found[0].toLowerCase().includes('dejavu') ? 'DejaVu Sans' : 'Arial',
    };
  }
  return { loadSystemFonts: true };
}

/**
 * Renderiza el Reel completo:
 * - 1080×1920, 30 fps, H.264 MP4 (yuv420p, +faststart)
 * - Portada cover.jpg
 * - caption.txt
 *
 * Usa @resvg/resvg-js + pipe raw RGBA directo a ffmpeg (sin escribir 1.100 PNGs a disco),
 * logrando renderizar un Reel de 35–40s en < 1 min en CPU (GitHub Actions sin GPU).
 */
export async function renderReel(
  script: ParsedReelScript,
  outputDir: string
): Promise<RenderReelResult> {
  const startedAt = Date.now();
  fs.mkdirSync(outputDir, { recursive: true });
  const workDir = path.join(outputDir, '.work');
  fs.mkdirSync(workDir, { recursive: true });

  const ffmpeg = resolveFfmpegPath();
  const fontOpts = resolveFontOptions();
  const { width, height, fps } = IDENTITY.video;

  console.log(`[DatoOculto] 1/4 Sintetizando voz (${IDENTITY.voice.edgeVoice}, ${script.velocidadVoz})...`);
  const narration = synthesizeNarration(script, workDir);
  const totalFrames = Math.ceil(narration.totalDurationSec * fps);
  console.log(
    `[DatoOculto] Audio listo: ${narration.totalDurationSec.toFixed(2)}s (${totalFrames} fotogramas a ${fps} fps)`
  );

  // 2/4 Portada JPG
  console.log('[DatoOculto] 2/4 Renderizando portada cover.jpg...');
  const coverSvg = renderCoverSvg(script);
  const coverPngPath = path.join(workDir, 'cover.png');
  const coverPath = path.join(outputDir, 'cover.jpg');
  const coverResvg = new Resvg(coverSvg, {
    fitTo: { mode: 'width', value: width },
    font: fontOpts,
  });
  fs.writeFileSync(coverPngPath, coverResvg.render().asPng());
  execFileSync(
    ffmpeg,
    ['-y', '-v', 'error', '-i', coverPngPath, '-q:v', '2', coverPath],
    { stdio: 'ignore' }
  );

  // 3/4 Caption
  const captionPath = path.join(outputDir, 'caption.txt');
  fs.writeFileSync(captionPath, buildCaptionText(script), 'utf8');

  // 4/4 Render frame-a-frame directo por pipe RGBA -> ffmpeg H.264
  console.log('[DatoOculto] 3/4 Renderizando animación 2D frame a frame (SVG -> RGBA -> H.264)...');
  const videoPath = path.join(outputDir, 'reel.mp4');

  const ffmpegProc = spawn(
    ffmpeg,
    [
      '-y',
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${width}x${height}`,
      '-r',
      String(fps),
      '-i',
      'pipe:0',
      '-i',
      narration.audioPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-shortest',
      '-movflags',
      '+faststart',
      videoPath,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'] }
  );

  let ffmpegStderr = '';
  ffmpegProc.stderr.on('data', (chunk) => {
    ffmpegStderr += chunk.toString();
  });

  const ffmpegExit = new Promise<void>((resolve, reject) => {
    ffmpegProc.on('error', reject);
    ffmpegProc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg terminó con código ${code}: ${ffmpegStderr}`));
    });
  });

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const globalTime = frameIdx / fps;
    const audioLevel = narration.frameAmplitudes[frameIdx] ?? 0;

    const svg = renderFrameSvg({
      script,
      timedScenes: narration.timedScenes,
      globalTime,
      audioLevel,
    });

    const rendered = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: fontOpts,
    }).render();

    const rgbaBuffer = Buffer.from(rendered.pixels);
    const canContinue = ffmpegProc.stdin.write(rgbaBuffer);
    if (!canContinue) {
      await new Promise<void>((resolve) => ffmpegProc.stdin.once('drain', resolve));
    }

    if (frameIdx > 0 && frameIdx % 150 === 0) {
      const pct = Math.round((frameIdx / totalFrames) * 100);
      console.log(`[DatoOculto] Progreso render: ${pct}% (${frameIdx}/${totalFrames} frames)`);
    }
  }

  ffmpegProc.stdin.end();
  await ffmpegExit;

  // Limpiar temporales
  fs.rmSync(workDir, { recursive: true, force: true });

  const renderElapsedSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
  console.log(`[DatoOculto] 4/4 ¡Listo en ${renderElapsedSec}s! -> ${videoPath}`);

  return {
    videoPath,
    coverPath,
    captionPath,
    durationSec: narration.totalDurationSec,
    totalFrames,
    renderElapsedSec,
  };
}
