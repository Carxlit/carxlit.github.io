import { IDENTITY } from '../config/identity.js';
import type { Emocion, Gesto } from '../parser/scene-parser.js';
import { clamp } from './math.js';

export type Viseme = 'closed' | 'A' | 'E' | 'O' | 'FV' | 'smile';

export interface PuppetPose {
  emocion: Emocion;
  gesto: Gesto;
  viseme: Viseme;
  audioLevel: number; // 0..1
  globalTime: number;
  sceneTime: number;
  x?: number;
  y?: number;
  scale?: number;
}

/**
 * Determina el visema simple a partir del nivel de amplitud de audio y el carácter/palabra activa.
 */
export function selectViseme(audioLevel: number, activeWord: string, timeSec: number, emocion: Emocion): Viseme {
  if (audioLevel < 0.065) {
    return emocion === 'risa' ? 'smile' : 'closed';
  }
  const clean = activeWord.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!clean) {
    return audioLevel > 0.35 ? 'A' : 'E';
  }
  // Muestreo rápido de sílabas según el tiempo para dar variación orgánica
  const idx = Math.floor(timeSec * 11) % clean.length;
  const ch = clean[idx];
  if (ch === 'o' || ch === 'u') return 'O';
  if (ch === 'a') return 'A';
  if (ch === 'e' || ch === 'i') return 'E';
  if (ch === 'f' || ch === 'v' || ch === 's' || ch === 'z') return 'FV';
  if (ch === 'm' || ch === 'p' || ch === 'b') return 'closed';
  return audioLevel > 0.4 ? 'A' : 'E';
}

function renderEyebrows(emocion: Emocion): string {
  const browColor = IDENTITY.palette.hair;
  switch (emocion) {
    case 'sorpresa':
    case 'asombro':
      return `
        <path d="M -52 -52 Q -32 -70 -12 -54" fill="none" stroke="${browColor}" stroke-width="8" stroke-linecap="round" />
        <path d="M 12 -54 Q 32 -70 52 -52" fill="none" stroke="${browColor}" stroke-width="8" stroke-linecap="round" />`;
    case 'duda':
      return `
        <path d="M -52 -46 Q -32 -40 -12 -46" fill="none" stroke="${browColor}" stroke-width="8" stroke-linecap="round" />
        <path d="M 12 -52 Q 34 -68 54 -52" fill="none" stroke="${browColor}" stroke-width="8" stroke-linecap="round" />`;
    case 'risa':
      return `
        <path d="M -52 -50 Q -32 -60 -12 -48" fill="none" stroke="${browColor}" stroke-width="8" stroke-linecap="round" />
        <path d="M 12 -48 Q 32 -60 52 -50" fill="none" stroke="${browColor}" stroke-width="8" stroke-linecap="round" />`;
    case 'serio':
      return `
        <path d="M -52 -48 L -12 -38" fill="none" stroke="${browColor}" stroke-width="8.5" stroke-linecap="round" />
        <path d="M 52 -48 L 12 -38" fill="none" stroke="${browColor}" stroke-width="8.5" stroke-linecap="round" />`;
    case 'neutral':
    default:
      return `
        <path d="M -50 -46 Q -32 -52 -14 -46" fill="none" stroke="${browColor}" stroke-width="7.5" stroke-linecap="round" />
        <path d="M 14 -46 Q 32 -52 50 -46" fill="none" stroke="${browColor}" stroke-width="7.5" stroke-linecap="round" />`;
  }
}

function renderMouth(viseme: Viseme, emocion: Emocion): string {
  const { petrolDeep, white, amber } = IDENTITY.palette;
  switch (viseme) {
    case 'A':
      return `
        <path d="M -26 24 Q 0 20 26 24 Q 24 58 0 58 Q -24 58 -26 24 Z" fill="#5A1A22" stroke="${petrolDeep}" stroke-width="4" />
        <path d="M -18 26 Q 0 23 18 26 L 16 33 L -16 33 Z" fill="${white}" />
        <ellipse cx="0" cy="50" rx="13" ry="6" fill="#D95D67" />`;
    case 'O':
      return `
        <ellipse cx="0" cy="38" rx="15" ry="19" fill="#5A1A22" stroke="${petrolDeep}" stroke-width="4" />
        <ellipse cx="0" cy="48" rx="8" ry="5" fill="#D95D67" />`;
    case 'E':
      return `
        <path d="M -28 30 Q 0 26 28 30 Q 24 46 0 46 Q -24 46 -28 30 Z" fill="#5A1A22" stroke="${petrolDeep}" stroke-width="4" />
        <rect x="-20" y="30" width="40" height="7" rx="3" fill="${white}" />`;
    case 'FV':
      return `
        <path d="M -22 33 Q 0 31 22 33" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />
        <rect x="-15" y="32" width="30" height="7" rx="2" fill="${white}" stroke="${petrolDeep}" stroke-width="2" />`;
    case 'smile':
      return `
        <path d="M -28 28 Q 0 54 28 28" fill="none" stroke="${petrolDeep}" stroke-width="5.5" stroke-linecap="round" />
        <path d="M -22 31 Q 0 46 22 31 Z" fill="${white}" opacity="0.92" />`;
    case 'closed':
    default:
      if (emocion === 'sorpresa' || emocion === 'asombro') {
        return `<circle cx="0" cy="36" r="9" fill="#5A1A22" stroke="${petrolDeep}" stroke-width="4" />`;
      }
      if (emocion === 'duda') {
        return `<path d="M -20 36 Q -4 31 18 39" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />`;
      }
      return `<path d="M -22 33 Q 0 43 22 33" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />
              <circle cx="0" cy="33" r="0" fill="${amber}" />`;
  }
}

/**
 * Linterna ámbar icónica del explorador de Dato Oculto
 */
function renderLantern(x: number, y: number, globalTime: number, angleDeg = 0): string {
  const { petrolDeep, amber, amberBright, white } = IDENTITY.palette;
  const flicker = 0.85 + 0.15 * Math.sin(globalTime * 11.5);
  const haloR = 86 + Math.sin(globalTime * 6) * 8;
  return `
  <g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})">
    <!-- Halo luminoso ámbar -->
    <circle cx="0" cy="34" r="${haloR.toFixed(1)}" fill="${amber}" opacity="${(0.24 * flicker).toFixed(2)}" />
    <circle cx="0" cy="34" r="${(haloR * 0.55).toFixed(1)}" fill="${amberBright}" opacity="${(0.32 * flicker).toFixed(2)}" />
    <!-- Asa -->
    <path d="M -16 -6 C -16 -24 16 -24 16 -6" fill="none" stroke="${amber}" stroke-width="5" />
    <!-- Tapa superior -->
    <path d="M -24 4 L 24 4 L 16 -8 L -16 -8 Z" fill="${petrolDeep}" stroke="${amber}" stroke-width="3" />
    <!-- Cuerpo de cristal iluminado -->
    <rect x="-20" y="4" width="40" height="54" rx="8" fill="${amber}" stroke="${petrolDeep}" stroke-width="4" />
    <rect x="-12" y="12" width="24" height="38" rx="5" fill="${amberBright}" opacity="${flicker.toFixed(2)}" />
    <!-- Llama/núcleo blanco -->
    <ellipse cx="0" cy="32" rx="7" ry="13" fill="${white}" opacity="0.92" />
    <!-- Base -->
    <rect x="-24" y="56" width="48" height="12" rx="5" fill="${petrolDeep}" stroke="${amber}" stroke-width="3" />
  </g>`;
}

/**
 * Títere vectorial por capas del joven explorador con hoodie verde petróleo y linterna ámbar.
 */
export function renderExplorerPuppetSvg(pose: PuppetPose): string {
  const {
    emocion,
    gesto,
    viseme,
    audioLevel,
    globalTime,
    sceneTime,
    x = 340,
    y = 1090,
    scale = 1.0,
  } = pose;
  const { petrol, petrolDeep, petrolMid, petrolLight, amber, amberBright, white, skin, skinShadow, hair } =
    IDENTITY.palette;

  // Respiración y movimiento orgánico
  const breathY = Math.sin(globalTime * 2.4) * 5;
  const talkBounce = audioLevel * -6;

  // Inclinación de cabeza según emoción y ritmo de voz
  const baseTilt =
    emocion === 'duda'
      ? -9
      : emocion === 'sorpresa' || emocion === 'asombro'
        ? 5
        : emocion === 'risa'
          ? 4
          : 0;
  const headTilt = baseTilt + Math.sin(globalTime * 2.9) * 3.5 + audioLevel * 2.5;

  // Parpadeo automático natural (~cada 3.3s, duración 140ms)
  const blinkCycle = globalTime % 3.3;
  const isBlinking = blinkCycle > 3.16 && blinkCycle < 3.3;
  const eyeScaleY = isBlinking ? 0.1 : emocion === 'sorpresa' || emocion === 'asombro' ? 1.16 : 1.0;

  // Elevación de hombros en gesto "encogerse"
  const shrugOffset = gesto === 'encogerse' ? -18 + Math.sin(sceneTime * 5) * 4 : 0;

  // Dedos contados en gesto "contar" (1 -> 2 -> 3)
  const countFingers = Math.min(3, Math.floor(sceneTime / 0.85) + 1);

  // Brazos según gesto
  let leftArmSvg = '';
  let rightArmSvg = '';

  switch (gesto) {
    case 'senalar': {
      // Brazo izquierdo sostiene linterna abajo; brazo derecho señala arriba a la derecha (hacia el prop)
      leftArmSvg = `
        <g transform="translate(-105, ${10 + shrugOffset}) rotate(${(8 + Math.sin(globalTime * 2) * 3).toFixed(1)})">
          <path d="M 0 0 Q -48 68 -24 132" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <path d="M 0 0 Q -48 68 -24 132" fill="none" stroke="${petrolDeep}" stroke-width="48" stroke-linecap="round" opacity="0.2" />
          <circle cx="-24" cy="140" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
          ${renderLantern(-28, 152, globalTime, -6)}
        </g>`;
      const pointAngle = -42 + Math.sin(sceneTime * 5.5) * 5;
      rightArmSvg = `
        <g transform="translate(105, ${4 + shrugOffset}) rotate(${pointAngle.toFixed(1)})">
          <path d="M 0 0 Q 64 -26 126 -72" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <!-- Mano señalando -->
          <g transform="translate(132, -78) rotate(-25)">
            <circle cx="0" cy="0" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
            <rect x="8" y="-12" width="38" height="14" rx="7" fill="${skin}" stroke="${petrolDeep}" stroke-width="3.5" />
          </g>
        </g>`;
      break;
    }
    case 'encogerse': {
      leftArmSvg = `
        <g transform="translate(-108, ${-10 + shrugOffset}) rotate(${(-18 + Math.sin(sceneTime * 4) * 5).toFixed(1)})">
          <path d="M 0 0 Q -58 32 -86 -18" fill="none" stroke="${petrolLight}" stroke-width="42" stroke-linecap="round" />
          <ellipse cx="-92" cy="-26" rx="26" ry="16" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
        </g>`;
      rightArmSvg = `
        <g transform="translate(108, ${-10 + shrugOffset}) rotate(${(18 - Math.sin(sceneTime * 4) * 5).toFixed(1)})">
          <path d="M 0 0 Q 58 32 86 -18" fill="none" stroke="${petrolLight}" stroke-width="42" stroke-linecap="round" />
          <ellipse cx="92" cy="-26" rx="26" ry="16" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
          ${renderLantern(92, 4, globalTime, 8)}
        </g>`;
      break;
    }
    case 'contar': {
      leftArmSvg = `
        <g transform="translate(-105, 10) rotate(${(6 + Math.sin(globalTime * 2) * 3).toFixed(1)})">
          <path d="M 0 0 Q -44 66 -22 128" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <circle cx="-22" cy="136" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
          ${renderLantern(-26, 150, globalTime, -5)}
        </g>`;
      const fingerAngles = [-22, 0, 22].slice(0, countFingers);
      rightArmSvg = `
        <g transform="translate(105, 6) rotate(${(-18 + Math.sin(sceneTime * 4) * 4).toFixed(1)})">
          <path d="M 0 0 Q 56 18 96 -52" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <g transform="translate(100, -64)">
            ${fingerAngles
              .map(
                (ang) =>
                  `<rect x="-6" y="-44" width="12" height="36" rx="6" fill="${skin}" stroke="${petrolDeep}" stroke-width="3" transform="rotate(${ang})" />`
              )
              .join('')}
            <circle cx="0" cy="0" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
          </g>
        </g>`;
      break;
    }
    case 'linterna': {
      // Sostiene la linterna ámbar en alto iluminando el dato
      leftArmSvg = `
        <g transform="translate(-105, 12) rotate(10)">
          <path d="M 0 0 Q -42 66 -18 124" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <circle cx="-18" cy="132" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
        </g>`;
      const liftAngle = -24 + Math.sin(globalTime * 2.5) * 4;
      rightArmSvg = `
        <g transform="translate(102, 2) rotate(${liftAngle.toFixed(1)})">
          <path d="M 0 0 Q 54 -10 104 -86" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <circle cx="108" cy="-94" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
          ${renderLantern(112, -84, globalTime, 12)}
        </g>`;
      break;
    }
    case 'neutral':
    default: {
      leftArmSvg = `
        <g transform="translate(-105, 12) rotate(${(6 + Math.sin(globalTime * 2.2) * 3).toFixed(1)})">
          <path d="M 0 0 Q -44 68 -24 130" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <circle cx="-24" cy="138" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
          ${renderLantern(-28, 152, globalTime, -4)}
        </g>`;
      rightArmSvg = `
        <g transform="translate(105, 12) rotate(${(-6 - Math.sin(globalTime * 2.2) * 3).toFixed(1)})">
          <path d="M 0 0 Q 44 68 24 130" fill="none" stroke="${petrolLight}" stroke-width="44" stroke-linecap="round" />
          <circle cx="24" cy="138" r="22" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
        </g>`;
      break;
    }
  }

  // Pupilas: miran ligeramente hacia el prop a la derecha cuando señala
  const pupilOffsetX = gesto === 'senalar' ? 6 : Math.sin(globalTime * 0.9) * 3;
  const pupilOffsetY = emocion === 'duda' ? -4 : 0;

  return `
  <g id="explorer-puppet" transform="translate(${x}, ${(y + breathY).toFixed(1)}) scale(${scale.toFixed(3)})">
    <!-- Sombra base -->
    <ellipse cx="0" cy="245" rx="135" ry="26" fill="${petrolDeep}" opacity="0.55" />

    <!-- Brazos (capa trasera/media) -->
    ${leftArmSvg}
    ${rightArmSvg}

    <!-- Capucha trasera del hoodie verde petróleo -->
    <path d="M -112 -36 C -126 -140 126 -140 112 -36 C 122 18 86 44 0 44 C -86 44 -122 18 -112 -36 Z"
          fill="${petrolMid}" stroke="${petrolDeep}" stroke-width="6" />

    <!-- Torso / Hoodie verde -->
    <path d="M -108 10 C -114 -32 -66 -46 0 -46 C 66 -46 114 -32 108 10 L 122 218 C 122 234 92 246 0 246 C -92 246 -122 234 -122 218 Z"
          fill="${petrolLight}" stroke="${petrolDeep}" stroke-width="6" />
    <!-- Sombra lateral del hoodie -->
    <path d="M 42 -42 C 92 -34 114 -16 108 12 L 122 218 C 122 232 98 242 46 245 L 42 -42 Z"
          fill="${petrol}" opacity="0.45" />
    <!-- Bolsillo canguro -->
    <path d="M -68 124 L 68 124 L 82 204 L -82 204 Z" fill="${petrolMid}" stroke="${petrolDeep}" stroke-width="4" stroke-linejoin="round" />
    <!-- Cordones ámbar del hoodie -->
    <path d="M -26 -24 Q -32 34 -24 76" fill="none" stroke="${amber}" stroke-width="7" stroke-linecap="round" />
    <path d="M 26 -24 Q 32 34 24 76" fill="none" stroke="${amber}" stroke-width="7" stroke-linecap="round" />
    <circle cx="-24" cy="78" r="6" fill="${amberBright}" />
    <circle cx="24" cy="78" r="6" fill="${amberBright}" />
    <!-- Pin pequeño del ojo en el pecho -->
    <g transform="translate(54, 48) scale(0.36)">
      <circle cx="0" cy="0" r="38" fill="${petrolDeep}" stroke="${amber}" stroke-width="6" />
      <path d="M -26 0 Q 0 -20 26 0 Q 0 20 -26 0 Z" fill="${white}" />
      <circle cx="0" cy="0" r="10" fill="${amber}" />
    </g>

    <!-- Cuello -->
    <rect x="-26" y="-68" width="52" height="42" rx="14" fill="${skinShadow}" stroke="${petrolDeep}" stroke-width="4" />

    <!-- Cabeza animada (inclinación + rebote de voz) -->
    <g id="puppet-head" transform="translate(0, ${(-148 + talkBounce).toFixed(1)}) rotate(${headTilt.toFixed(2)})">
      <!-- Orejas -->
      <circle cx="-94" cy="4" r="20" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
      <circle cx="94" cy="4" r="20" fill="${skin}" stroke="${petrolDeep}" stroke-width="4" />
      <!-- Rostro -->
      <rect x="-92" y="-102" width="184" height="192" rx="84" fill="${skin}" stroke="${petrolDeep}" stroke-width="6" />
      <!-- Rubor sutil -->
      <ellipse cx="-54" cy="18" rx="16" ry="9" fill="#E68A7E" opacity="0.28" />
      <ellipse cx="54" cy="18" rx="16" ry="9" fill="#E68A7E" opacity="0.28" />
      <!-- Cabello estilizado de explorador -->
      <path d="M -94 -28 C -98 -104 -32 -128 24 -120 C 78 -112 102 -78 94 -26 C 72 -58 46 -72 8 -68 C -28 -64 -58 -76 -94 -28 Z"
            fill="${hair}" stroke="${petrolDeep}" stroke-width="5" stroke-linejoin="round" />
      <!-- Mechón dinámico -->
      <path d="M -26 -116 Q 12 -142 46 -108 Q 16 -106 -26 -116 Z" fill="${hair}" />

      <!-- Ojos con parpadeo -->
      <g transform="translate(-34, -14) scale(1, ${clamp(eyeScaleY, 0.08, 1.2).toFixed(2)})">
        <ellipse cx="0" cy="0" rx="20" ry="24" fill="${white}" stroke="${petrolDeep}" stroke-width="4" />
        <circle cx="${pupilOffsetX.toFixed(1)}" cy="${pupilOffsetY.toFixed(1)}" r="10" fill="${petrolDeep}" />
        <circle cx="${(pupilOffsetX - 3.5).toFixed(1)}" cy="${(pupilOffsetY - 4).toFixed(1)}" r="3.6" fill="${white}" />
      </g>
      <g transform="translate(34, -14) scale(1, ${clamp(eyeScaleY, 0.08, 1.2).toFixed(2)})">
        <ellipse cx="0" cy="0" rx="20" ry="24" fill="${white}" stroke="${petrolDeep}" stroke-width="4" />
        <circle cx="${pupilOffsetX.toFixed(1)}" cy="${pupilOffsetY.toFixed(1)}" r="10" fill="${petrolDeep}" />
        <circle cx="${(pupilOffsetX - 3.5).toFixed(1)}" cy="${(pupilOffsetY - 4).toFixed(1)}" r="3.6" fill="${white}" />
      </g>

      <!-- Cejas expresivas -->
      ${renderEyebrows(emocion)}

      <!-- Nariz -->
      <path d="M -4 4 Q 6 12 -2 18" fill="none" stroke="${skinShadow}" stroke-width="5" stroke-linecap="round" />

      <!-- Boca con visemas -->
      ${renderMouth(viseme, emocion)}
    </g>
  </g>`;
}
