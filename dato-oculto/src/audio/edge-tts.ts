import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { IDENTITY } from '../config/identity.js';
import type { TimedScene, WordTiming } from '../engine/frame-renderer.js';
import type { ParsedReelScript } from '../parser/scene-parser.js';
import { resolveFfmpegPath } from './ffmpeg-locator.js';

interface RawWordEvent {
  text: string;
  offsetSec: number;
  durationSec: number;
}

interface RawSceneAudioMeta {
  index: number;
  audioPath: string;
  durationSec: number;
  words: RawWordEvent[];
}

export interface SynthesizedNarration {
  audioPath: string;
  totalDurationSec: number;
  timedScenes: TimedScene[];
  frameAmplitudes: number[]; // 1 valor (0..1) por fotograma a 30fps
}

const EDGE_TTS_PY_SCRIPT = `
import asyncio, json, sys, os
import edge_tts

async def synth_scene(text, voice, rate, out_mp3):
    last_err = None
    for attempt in range(4):
        try:
            comm = edge_tts.Communicate(text, voice=voice, rate=rate, boundary="WordBoundary")
            words = []
            audio_bytes = 0
            with open(out_mp3, "wb") as f:
                async for chunk in comm.stream():
                    if chunk["type"] == "audio":
                        f.write(chunk["data"])
                        audio_bytes += len(chunk["data"])
                    elif chunk["type"] == "WordBoundary":
                        words.append({
                            "text": chunk["text"],
                            "offsetSec": chunk["offset"] / 10_000_000.0,
                            "durationSec": chunk["duration"] / 10_000_000.0,
                        })
            if audio_bytes > 0:
                last_end = max((w["offsetSec"] + w["durationSec"] for w in words), default=2.2)
                return {"audioPath": out_mp3, "durationSec": round(last_end + 0.14, 3), "words": words}
        except Exception as e:
            last_err = e
        await asyncio.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"Edge TTS fallo tras reintentos: {last_err}")

async def main():
    payload = json.loads(sys.stdin.read())
    voice = payload["voice"]
    rate = payload["rate"]
    out_dir = payload["outDir"]
    os.makedirs(out_dir, exist_ok=True)
    results = []
    for idx, scene in enumerate(payload["scenes"]):
        mp3_path = os.path.join(out_dir, f"scene_{idx:02d}.mp3")
        meta = await synth_scene(scene["textoHablado"], voice, rate, mp3_path)
        meta["index"] = idx
        results.append(meta)
        await asyncio.sleep(0.25)
    print(json.dumps(results, ensure_ascii=False))

asyncio.run(main())
`;

/**
 * Mide la duración exacta de un archivo de audio usando ffmpeg (sin depender de ffprobe).
 */
function measureAudioDuration(ffmpeg: string, filePath: string): number {
  try {
    const res = execFileSync(
      ffmpeg,
      ['-i', filePath, '-f', 'null', '-'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const match = res.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (match) {
      return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    }
  } catch (err: any) {
    const stderr = String(err?.stderr || '');
    const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (match) {
      return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    }
  }
  return 2.5;
}

/**
 * Alinea las palabras originales de pantalla con los timestamps hablados de Edge TTS.
 * Así los subtítulos muestran cifras legibles ("2.491") mientras el audio narra ("2 mil 491").
 */
function alignDisplayWordsToAudio(
  displayWords: string[],
  rawWords: RawWordEvent[],
  sceneStartSec: number,
  sceneDurationSec: number,
  sceneIndex: number
): WordTiming[] {
  if (displayWords.length === 0) return [];

  if (rawWords.length === 0) {
    const step = sceneDurationSec / displayWords.length;
    return displayWords.map((word, i) => ({
      word,
      startSec: sceneStartSec + i * step,
      endSec: sceneStartSec + (i + 1) * step,
      sceneIndex,
    }));
  }

  // Mapeo proporcional cuando el normalizador expande "2.491" -> "2 mil 491"
  const spokenStart = rawWords[0].offsetSec;
  const spokenEnd = Math.max(
    rawWords[rawWords.length - 1].offsetSec + rawWords[rawWords.length - 1].durationSec,
    spokenStart + 0.4
  );

  if (displayWords.length === rawWords.length) {
    return displayWords.map((word, i) => ({
      word,
      startSec: sceneStartSec + rawWords[i].offsetSec,
      endSec: sceneStartSec + rawWords[i].offsetSec + Math.max(0.08, rawWords[i].durationSec),
      sceneIndex,
    }));
  }

  // Distribuir por peso de caracteres sobre el rango hablado real de Edge TTS
  const weights = displayWords.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const span = spokenEnd - spokenStart;

  let acc = spokenStart;
  return displayWords.map((word, i) => {
    const dur = (weights[i] / totalWeight) * span;
    const item: WordTiming = {
      word,
      startSec: sceneStartSec + acc,
      endSec: sceneStartSec + acc + Math.max(0.08, dur),
      sceneIndex,
    };
    acc += dur;
    return item;
  });
}

/**
 * Extrae la envolvente RMS por fotograma (30fps) para mover la boca sincronizada con la voz.
 */
function extractFrameAmplitudes(ffmpeg: string, audioPath: string, totalFrames: number, fps: number): number[] {
  const sampleRate = 16000;
  const raw = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', audioPath, '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 64 * 1024 * 1024 }
  );

  const floatCount = Math.floor(raw.byteLength / 4);
  const samples = new Float32Array(raw.buffer, raw.byteOffset, floatCount);
  const samplesPerFrame = Math.floor(sampleRate / fps);

  const rmsValues: number[] = [];
  let maxRms = 0.001;

  for (let f = 0; f < totalFrames; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(samples.length, start + samplesPerFrame);
    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const s = samples[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / count);
    if (rms > maxRms) maxRms = rms;
    rmsValues.push(rms);
  }

  // Normalizar a 0..1 con suavizado ligero
  return rmsValues.map((v, i) => {
    const prev = i > 0 ? rmsValues[i - 1] : v;
    const smoothed = v * 0.72 + prev * 0.28;
    return Math.min(1, smoothed / (maxRms * 0.72));
  });
}

/**
 * Sintetiza todas las escenas con Edge TTS (es-MX-JorgeNeural, +20–28%),
 * las concatena en un solo MP3 con pausas breves y genera timings + envolvente de amplitud.
 */
export function synthesizeNarration(
  script: ParsedReelScript,
  workDir: string
): SynthesizedNarration {
  const ffmpeg = resolveFfmpegPath();
  const pyCmd = process.env.PYTHON_BIN || 'python';
  const ttsDir = path.join(workDir, 'tts');
  fs.mkdirSync(ttsDir, { recursive: true });

  const payload = JSON.stringify({
    voice: IDENTITY.voice.edgeVoice,
    rate: script.velocidadVoz,
    outDir: ttsDir,
    scenes: script.escenas.map((e) => ({ textoHablado: e.textoHablado })),
  });

  const stdout = execFileSync(pyCmd, ['-c', EDGE_TTS_PY_SCRIPT], {
    input: payload,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  const rawScenes: RawSceneAudioMeta[] = JSON.parse(stdout);
  const gapSec = 0.12;
  const gapWav = path.join(ttsDir, 'gap.wav');

  // Crear pausa corta de 120ms en WAV 44.1kHz mono
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `anullsrc=r=44100:cl=mono`,
      '-t',
      String(gapSec),
      gapWav,
    ],
    { stdio: 'ignore' }
  );

  // Normalizar cada escena a WAV uniforme y medir su duración exacta
  const concatEntries: string[] = [];
  const timedScenes: TimedScene[] = [];
  let cursorSec = 0;

  for (let i = 0; i < rawScenes.length; i++) {
    const meta = rawScenes[i];
    const wavPath = path.join(ttsDir, `scene_${String(i).padStart(2, '0')}.wav`);
    execFileSync(
      ffmpeg,
      ['-y', '-v', 'error', '-i', meta.audioPath, '-ar', '44100', '-ac', '1', wavPath],
      { stdio: 'ignore' }
    );

    const exactDur = measureAudioDuration(ffmpeg, wavPath);
    const sceneObj = script.escenas[i];
    const words = alignDisplayWordsToAudio(sceneObj.palabras, meta.words, cursorSec, exactDur, i);

    const endSec = cursorSec + exactDur + (i < rawScenes.length - 1 ? gapSec : 0.35);
    timedScenes.push({
      scene: sceneObj,
      startSec: cursorSec,
      endSec,
      words,
    });

    concatEntries.push(`file '${wavPath.replace(/\\/g, '/')}'`);
    if (i < rawScenes.length - 1) {
      concatEntries.push(`file '${gapWav.replace(/\\/g, '/')}'`);
    }
    cursorSec = endSec;
  }

  // Pausa final de 0.35s para cierre limpio en bucle
  const tailWav = path.join(ttsDir, 'tail.wav');
  execFileSync(
    ffmpeg,
    ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '0.35', tailWav],
    { stdio: 'ignore' }
  );
  concatEntries.push(`file '${tailWav.replace(/\\/g, '/')}'`);

  const concatListPath = path.join(ttsDir, 'concat.txt');
  fs.writeFileSync(concatListPath, concatEntries.join('\n'), 'utf8');

  const combinedAudioPath = path.join(workDir, 'narration.m4a');
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-v',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      combinedAudioPath,
    ],
    { stdio: 'ignore' }
  );

  const totalDurationSec = Number(cursorSec.toFixed(2));
  const totalFrames = Math.ceil(totalDurationSec * IDENTITY.video.fps);
  const frameAmplitudes = extractFrameAmplitudes(ffmpeg, combinedAudioPath, totalFrames, IDENTITY.video.fps);

  return {
    audioPath: combinedAudioPath,
    totalDurationSec,
    timedScenes,
    frameAmplitudes,
  };
}
