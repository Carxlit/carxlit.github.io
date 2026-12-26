import { IDENTITY } from '../config/identity.js';
import type { ParsedReelScript, ParsedScene } from '../parser/scene-parser.js';
import { renderBackgroundSvg } from './backgrounds.js';
import { renderLogoSvg } from './logo.js';
import { clamp, easeOutCubic, escapeXml } from './math.js';
import { renderPropSvg } from './props.js';
import { renderExplorerPuppetSvg, selectViseme } from './puppet.js';

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
  sceneIndex: number;
}

export interface TimedScene {
  scene: ParsedScene;
  startSec: number;
  endSec: number;
  words: WordTiming[];
}

export interface RenderFrameInput {
  script: ParsedReelScript;
  timedScenes: TimedScene[];
  globalTime: number;
  audioLevel: number;
}

/**
 * Agrupa palabras de la escena en bloques de 3-4 palabras para karaoke rápido
 * (tercio inferior, mayúsculas, blanco con palabra activa en ámbar, borde negro).
 */
function renderKaraokeSubtitles(words: WordTiming[], globalTime: number): string {
  if (words.length === 0) return '';

  // Encontrar índice de palabra activa
  let activeIdx = words.findIndex((w) => globalTime >= w.startSec && globalTime <= w.endSec);
  if (activeIdx === -1) {
    // Si estamos entre palabras, tomar la última palabra ya iniciada
    for (let i = words.length - 1; i >= 0; i--) {
      if (globalTime >= words[i].startSec) {
        activeIdx = i;
        break;
      }
    }
    if (activeIdx === -1) activeIdx = 0;
  }

  // Ventana de 4 palabras por bloque (2 arriba, 2 abajo o 1 línea de hasta 4 cortas)
  const chunkSize = 4;
  const chunkIndex = Math.floor(activeIdx / chunkSize);
  const chunk = words.slice(chunkIndex * chunkSize, (chunkIndex + 1) * chunkSize);

  // Dividir chunk en 1 o 2 líneas según longitud de caracteres
  const lines: WordTiming[][] = [];
  let currentLine: WordTiming[] = [];
  let currentChars = 0;
  for (const w of chunk) {
    const upperLen = w.word.length;
    if (currentLine.length > 0 && currentChars + upperLen + 1 > 16) {
      lines.push(currentLine);
      currentLine = [w];
      currentChars = upperLen;
    } else {
      currentLine.push(w);
      currentChars += (currentLine.length > 1 ? 1 : 0) + upperLen;
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);

  const { amber, white, black } = IDENTITY.palette;
  const baseY = lines.length === 1 ? 1500 : 1458;
  const lineHeight = 86;

  return lines
    .map((line, lineIdx) => {
      const y = baseY + lineIdx * lineHeight;
      const tspans = line
        .map((w, idx) => {
          const isActive = w === words[activeIdx];
          const fill = isActive ? amber : white;
          const fontSize = isActive ? 74 : 66;
          const prefix = idx > 0 ? ' ' : '';
          return `<tspan fill="${fill}" font-size="${fontSize}">${prefix}${escapeXml(w.word.toUpperCase())}</tspan>`;
        })
        .join('');

      return `
      <text x="540" y="${y}" text-anchor="middle"
            font-family="Arial Black, Impact, DejaVu Sans, sans-serif" font-weight="900"
            stroke="${black}" stroke-width="18" stroke-linejoin="round" paint-order="stroke"
            letter-spacing="1.2">
        ${tspans}
      </text>`;
    })
    .join('');
}

/**
 * Cifra héroe en ámbar visible desde el segundo 0 en la zona segura superior.
 */
function renderHeroStatBanner(cifra: string, subtitulo: string, sceneTime: number, globalTime: number): string {
  const { petrolDeep, petrolMid, amber, white } = IDENTITY.palette;
  // Entrada sutil solo en el primer 0.25s del video; después siempre fija y legible
  const alpha = globalTime < 0.25 ? clamp(globalTime / 0.25, 0.35, 1) : 1;
  const pulse = 1 + Math.sin(sceneTime * 3) * 0.012;
  const fontSize = cifra.length > 14 ? 64 : cifra.length > 10 ? 74 : 88;

  return `
  <g id="hero-stat-banner" opacity="${alpha.toFixed(2)}" transform="translate(540, 278) scale(${pulse.toFixed(3)})">
    <rect x="-460" y="-92" width="920" height="${subtitulo ? 176 : 138}" rx="32"
          fill="${petrolDeep}" fill-opacity="0.86" stroke="${amber}" stroke-width="4.5" />
    <rect x="-448" y="-80" width="896" height="${subtitulo ? 152 : 114}" rx="24"
          fill="${petrolMid}" fill-opacity="0.28" />
    <text x="0" y="${subtitulo ? 6 : 24}" text-anchor="middle" fill="${amber}"
          font-family="Arial Black, Impact, DejaVu Sans, sans-serif" font-size="${fontSize}" font-weight="900"
          stroke="#000000" stroke-width="10" stroke-linejoin="round" paint-order="stroke" letter-spacing="1.5">
      ${escapeXml(cifra.toUpperCase())}
    </text>
    ${
      subtitulo
        ? `<text x="0" y="56" text-anchor="middle" fill="${white}"
                font-family="Arial, DejaVu Sans, sans-serif" font-size="30" font-weight="700" letter-spacing="1">
            ${escapeXml(subtitulo)}
          </text>`
        : ''
    }
  </g>`;
}

/**
 * Renderiza un fotograma completo 1080×1920 en SVG.
 */
export function renderFrameSvg(input: RenderFrameInput): string {
  const { script, timedScenes, globalTime, audioLevel } = input;
  const { width, height } = IDENTITY.video;
  const { petrolDeep, amber, white } = IDENTITY.palette;

  // Encontrar escena activa
  let current = timedScenes[timedScenes.length - 1];
  for (const ts of timedScenes) {
    if (globalTime >= ts.startSec && globalTime < ts.endSec) {
      current = ts;
      break;
    }
  }

  const sceneTime = Math.max(0, globalTime - current.startSec);
  const sceneDuration = Math.max(0.1, current.endSec - current.startSec);
  const isClosing = current.scene.rol === 'cierre' || current.scene.index === timedScenes.length - 1;

  // Transición corta y suave entre escenas (0.22s): fade + desplazamiento ligero de 22px (sin zooms bruscos)
  const transT = clamp(sceneTime / 0.22, 0, 1);
  const transEase = easeOutCubic(transT);
  const stageOffsetX = current.scene.index === 0 ? 0 : (1 - transEase) * 24;
  const stageOpacity = current.scene.index === 0 ? 1 : 0.35 + 0.65 * transEase;

  // Palabra activa para sincronizar visema
  const activeWordObj =
    current.words.find((w) => globalTime >= w.startSec && globalTime <= w.endSec) ?? current.words[0];
  const viseme = selectViseme(audioLevel, activeWordObj?.word ?? '', globalTime, current.scene.emocion);

  // Posición del personaje: centrado en cierre o cuando no hay prop; a la izquierda cuando hay prop
  const hasProp = current.scene.prop !== 'ninguno';
  const puppetX = hasProp ? 320 : 540;
  const puppetY = hasProp ? 1055 : 1030;
  const puppetScale = hasProp ? 1.04 : 1.12;

  const closingCardSvg = isClosing
    ? `
    <g transform="translate(540, 620)">
      ${renderLogoSvg({ x: 0, y: -60, scale: 1.75, pulse: globalTime * 4 })}
      <rect x="-320" y="45" width="640" height="72" rx="36" fill="${amber}" />
      <text x="0" y="92" text-anchor="middle" fill="${petrolDeep}"
            font-family="Arial Black, DejaVu Sans, sans-serif" font-size="38" font-weight="900" letter-spacing="1">
        ${escapeXml(IDENTITY.handle.toUpperCase())}
      </text>
    </g>`
    : '';

  // Barra de progreso muy fina arriba del pie de fuente
  const totalDuration = timedScenes[timedScenes.length - 1]?.endSec || 38;
  const progressWidth = clamp(globalTime / totalDuration, 0, 1) * 920;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <!-- 1. Fondo con parallax suave y partículas ámbar -->
  ${renderBackgroundSvg(current.scene.fondo, globalTime, sceneTime)}

  <!-- 2. Encabezado de marca (logo ojo blanco + pupila ámbar) -->
  ${renderLogoSvg({ x: 112, y: 112, scale: 0.92, showText: true, pulse: globalTime * 3 })}

  <!-- 3. Cifra héroe en ámbar desde el segundo 0 -->
  ${renderHeroStatBanner(
    current.scene.cifraHeroeEfectiva,
    current.scene.subtituloHeroeEfectivo,
    sceneTime,
    globalTime
  )}

  <!-- 4. Escenario animado (prop con pop+rebote + títere explorador riggeado) -->
  <g opacity="${stageOpacity.toFixed(3)}" transform="translate(${stageOffsetX.toFixed(1)}, 0)">
    ${hasProp ? renderPropSvg(current.scene.prop, sceneTime, 775, 760) : closingCardSvg}
    ${renderExplorerPuppetSvg({
      emocion: current.scene.emocion,
      gesto: current.scene.gesto,
      viseme,
      audioLevel,
      globalTime,
      sceneTime,
      x: puppetX,
      y: puppetY,
      scale: puppetScale,
    })}
  </g>

  <!-- 5. Subtítulos karaoke palabra por palabra (tercio inferior) -->
  ${renderKaraokeSubtitles(current.words, globalTime)}

  <!-- 6. Barra de progreso discreta + fuente verificada en pantalla pequeña -->
  <g transform="translate(80, 1710)">
    <rect x="0" y="0" width="920" height="6" rx="3" fill="${white}" opacity="0.18" />
    <rect x="0" y="0" width="${progressWidth.toFixed(1)}" height="6" rx="3" fill="${amber}" />
    <text x="460" y="48" text-anchor="middle" fill="${white}" opacity="0.82"
          font-family="Arial, DejaVu Sans, sans-serif" font-size="24" font-weight="600">
      Fuente: ${escapeXml(script.fuente.nombre)} (${script.fuente.anio}) · ${escapeXml(IDENTITY.handle)}
    </text>
    <text x="460" y="84" text-anchor="middle" fill="${amber}" opacity="0.65"
          font-family="Arial, DejaVu Sans, sans-serif" font-size="20">
      Escena ${current.scene.index + 1}/${timedScenes.length} · ${sceneDuration.toFixed(1)}s
    </text>
  </g>
</svg>`;
}

/**
 * Genera la portada JPG (1080×1920) para la cuadrícula de Instagram.
 */
export function renderCoverSvg(script: ParsedReelScript): string {
  const { width, height } = IDENTITY.video;
  const { petrolDeep, amber, white } = IDENTITY.palette;
  const firstScene = script.escenas[0];

  // Dividir título en 2-3 líneas limpias sin truncar palabras
  const words = script.titulo.toUpperCase().split(/\s+/);
  const titleLines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line && (line + ' ' + w).length > 22) {
      titleLines.push(line);
      line = w;
    } else {
      line = line ? `${line} ${w}` : w;
    }
  }
  if (line) titleLines.push(line);

  const heroFontSize = script.cifraHeroe.length > 14 ? 66 : 78;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  ${renderBackgroundSvg(firstScene?.fondo ?? 'historia', 1.2, 1.0)}
  ${renderLogoSvg({ x: 540, y: 185, scale: 1.55, pulse: 0.4 })}
  <text x="540" y="295" text-anchor="middle" fill="${amber}"
        font-family="Arial Black, DejaVu Sans, sans-serif" font-size="32" font-weight="900" letter-spacing="4">
    DATO OCULTO
  </text>

  <!-- Cifra héroe gigante -->
  <rect x="70" y="345" width="940" height="220" rx="36" fill="${petrolDeep}" fill-opacity="0.9" stroke="${amber}" stroke-width="6" />
  <text x="540" y="468" text-anchor="middle" fill="${amber}"
        font-family="Arial Black, Impact, DejaVu Sans, sans-serif" font-size="${heroFontSize}" font-weight="900"
        stroke="#000000" stroke-width="10" stroke-linejoin="round" paint-order="stroke">
    ${escapeXml(script.cifraHeroe.toUpperCase())}
  </text>
  ${
    script.subtituloHeroe
      ? `<text x="540" y="532" text-anchor="middle" fill="${white}" font-family="Arial, DejaVu Sans, sans-serif" font-size="34" font-weight="700">
          ${escapeXml(script.subtituloHeroe)}
        </text>`
      : ''
  }

  <!-- Personaje + prop principal -->
  ${renderPropSvg(firstScene?.prop ?? 'piramide', 1.0, 770, 860)}
  ${renderExplorerPuppetSvg({
    emocion: 'sorpresa',
    gesto: 'senalar',
    viseme: 'A',
    audioLevel: 0.5,
    globalTime: 1.0,
    sceneTime: 1.0,
    x: 330,
    y: 1120,
    scale: 1.08,
  })}

  <!-- Titular en tercio inferior -->
  ${titleLines
    .slice(0, 4)
    .map(
      (l, i) => `
      <text x="540" y="${1455 + i * 74}" text-anchor="middle" fill="${white}"
            font-family="Arial Black, Impact, DejaVu Sans, sans-serif" font-size="56" font-weight="900"
            stroke="#000000" stroke-width="14" stroke-linejoin="round" paint-order="stroke">
        ${escapeXml(l)}
      </text>`
    )
    .join('')}

  <text x="540" y="1775" text-anchor="middle" fill="${amber}"
        font-family="Arial, DejaVu Sans, sans-serif" font-size="28" font-weight="700">
    Fuente: ${escapeXml(script.fuente.nombre)} (${script.fuente.anio}) · ${escapeXml(IDENTITY.handle)}
  </text>
</svg>`;
}
