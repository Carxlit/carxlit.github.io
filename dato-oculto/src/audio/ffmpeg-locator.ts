import { execFileSync } from 'child_process';

let cachedFfmpegPath: string | null = null;

/**
 * Resuelve la ruta a ffmpeg:
 * 1) Variable de entorno FFMPEG_PATH
 * 2) Binario `ffmpeg` en el PATH del sistema (Ubuntu GitHub Actions / local)
 * 3) Binario incluido en el paquete Python `imageio_ffmpeg` si está disponible
 */
export function resolveFfmpegPath(): string {
  if (cachedFfmpegPath) return cachedFfmpegPath;

  if (process.env.FFMPEG_PATH) {
    cachedFfmpegPath = process.env.FFMPEG_PATH;
    return cachedFfmpegPath;
  }

  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    cachedFfmpegPath = 'ffmpeg';
    return cachedFfmpegPath;
  } catch {
    // Continuar con respaldo de imageio_ffmpeg
  }

  const pyCmd = process.env.PYTHON_BIN || 'python';
  try {
    const out = execFileSync(
      pyCmd,
      ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    if (out) {
      cachedFfmpegPath = out;
      return cachedFfmpegPath;
    }
  } catch {
    // No disponible
  }

  throw new Error(
    'No se encontró ffmpeg. Instálalo en el sistema o define FFMPEG_PATH (en GitHub Actions: apt-get install ffmpeg).'
  );
}
