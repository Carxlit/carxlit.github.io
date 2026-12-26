import { IDENTITY } from '../config/identity.js';
import type { FondoType } from '../parser/scene-parser.js';
import { mulberry32 } from './math.js';

interface Particle {
  x: number;
  y: number;
  r: number;
  speedY: number;
  driftX: number;
  phase: number;
  baseAlpha: number;
}

const PARTICLES: Particle[] = (() => {
  const rand = mulberry32(20260733);
  return Array.from({ length: 28 }, () => ({
    x: rand() * 1080,
    y: rand() * 1920,
    r: 2.5 + rand() * 6.5,
    speedY: 16 + rand() * 34,
    driftX: 12 + rand() * 28,
    phase: rand() * Math.PI * 2,
    baseAlpha: 0.16 + rand() * 0.42,
  }));
})();

/**
 * Fondo vectorizado por escena con parallax suave (capas a distintas velocidades)
 * y partículas ámbar flotando. Sin zooms bruscos.
 */
export function renderBackgroundSvg(fondo: FondoType, globalTime: number, sceneTime: number): string {
  const { petrol, petrolDeep, petrolMid, petrolLight, amber, amberBright, white } = IDENTITY.palette;

  // Parallax muy suave: máximo ~18px/s en capa lejana, ~34px/s en capa cercana
  const pxSlow = Math.sin(globalTime * 0.25) * 28;
  const pxFast = Math.sin(globalTime * 0.42 + 0.8) * 52;
  const pySoft = Math.cos(globalTime * 0.22) * 12;

  let sceneLayers = '';

  switch (fondo) {
    case 'desierto': {
      sceneLayers = `
        <!-- Sol ámbar tenue en el horizonte -->
        <circle cx="${(820 + pxSlow * 0.4).toFixed(1)}" cy="${(460 + pySoft).toFixed(1)}" r="150" fill="${amber}" opacity="0.14" />
        <circle cx="${(820 + pxSlow * 0.4).toFixed(1)}" cy="${(460 + pySoft).toFixed(1)}" r="92" fill="${amber}" opacity="0.22" />
        <!-- Dunas lejanas -->
        <g transform="translate(${pxSlow.toFixed(1)}, 0)">
          <path d="M -120 1160 Q 180 980 480 1100 T 1220 1060 L 1220 1920 L -120 1920 Z" fill="${petrolMid}" opacity="0.72" />
          <!-- Silueta pirámides lejanas -->
          <polygon points="180,1085 330,875 480,1085" fill="${petrolLight}" opacity="0.45" />
          <polygon points="410,1095 520,945 630,1095" fill="${petrolLight}" opacity="0.35" />
        </g>
        <!-- Dunas cercanas -->
        <g transform="translate(${pxFast.toFixed(1)}, 0)">
          <path d="M -140 1320 Q 280 1180 640 1280 T 1240 1240 L 1240 1920 L -140 1920 Z" fill="${petrolDeep}" opacity="0.88" />
        </g>`;
      break;
    }
    case 'ciudad': {
      sceneLayers = `
        <!-- Cuadrícula urbana suave -->
        <g transform="translate(${pxSlow.toFixed(1)}, 0)" opacity="0.38">
          <rect x="40" y="740" width="120" height="580" rx="6" fill="${petrolLight}" />
          <rect x="190" y="620" width="145" height="700" rx="6" fill="${petrolMid}" />
          <rect x="370" y="790" width="110" height="530" rx="6" fill="${petrolLight}" />
          <rect x="520" y="560" width="160" height="760" rx="6" fill="${petrolMid}" />
          <rect x="720" y="690" width="130" height="630" rx="6" fill="${petrolLight}" />
          <rect x="880" y="610" width="150" height="710" rx="6" fill="${petrolMid}" />
        </g>
        <!-- Ventanas ámbar -->
        <g transform="translate(${pxFast.toFixed(1)}, 0)" opacity="0.28">
          ${[220, 260, 550, 595, 640, 910, 955]
            .map(
              (wx, idx) =>
                `<rect x="${wx}" y="${670 + (idx % 3) * 65}" width="18" height="28" rx="3" fill="${amber}" />`
            )
            .join('')}
        </g>`;
      break;
    }
    case 'historia': {
      sceneLayers = `
        <!-- Columnas clásicas y arcos -->
        <g transform="translate(${pxSlow.toFixed(1)}, 0)" opacity="0.28">
          ${[90, 290, 770, 950]
            .map(
              (cx) => `
              <rect x="${cx}" y="480" width="54" height="840" fill="${petrolLight}" />
              <rect x="${cx - 12}" y="465" width="78" height="22" rx="4" fill="${amber}" opacity="0.45" />`
            )
            .join('')}
        </g>
        <!-- Líneas de papiro / reloj solar -->
        <g transform="translate(${pxFast.toFixed(1)}, ${pySoft.toFixed(1)})" opacity="0.16">
          <circle cx="540" cy="860" r="340" fill="none" stroke="${amber}" stroke-width="3" stroke-dasharray="14 14" />
          <circle cx="540" cy="860" r="260" fill="none" stroke="${white}" stroke-width="2" />
        </g>`;
      break;
    }
    case 'espacio': {
      sceneLayers = `
        <!-- Órbitas planetarias -->
        <g transform="translate(${pxSlow.toFixed(1)}, ${pySoft.toFixed(1)})" opacity="0.25">
          <ellipse cx="540" cy="820" rx="480" ry="180" fill="none" stroke="${amber}" stroke-width="2.5" transform="rotate(-14 540 820)" />
          <ellipse cx="540" cy="820" rx="340" ry="125" fill="none" stroke="${white}" stroke-width="1.8" transform="rotate(18 540 820)" />
          <circle cx="880" cy="520" r="78" fill="${petrolLight}" opacity="0.7" />
        </g>`;
      break;
    }
    case 'oceano': {
      sceneLayers = `
        <g transform="translate(${pxSlow.toFixed(1)}, 0)" opacity="0.45">
          <path d="M -120 1050 Q 160 990 420 1050 T 980 1040 T 1260 1060 L 1260 1920 L -120 1920 Z" fill="${petrolMid}" />
        </g>
        <g transform="translate(${pxFast.toFixed(1)}, 0)" opacity="0.65">
          <path d="M -140 1200 Q 200 1130 520 1200 T 1240 1190 L 1240 1920 L -140 1920 Z" fill="${petrolDeep}" />
        </g>`;
      break;
    }
    case 'laboratorio': {
      sceneLayers = `
        <!-- Retícula científica -->
        <g transform="translate(${pxSlow.toFixed(1)}, ${pySoft.toFixed(1)})" opacity="0.16">
          ${Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${300 + i * 160}" x2="1080" y2="${300 + i * 160}" stroke="${amber}" stroke-width="1.5" />`).join('')}
          ${Array.from({ length: 7 }, (_, i) => `<line x1="${120 + i * 150}" y1="220" x2="${120 + i * 150}" y2="1650" stroke="${white}" stroke-width="1.2" />`).join('')}
        </g>`;
      break;
    }
    case 'naturaleza': {
      sceneLayers = `
        <g transform="translate(${pxSlow.toFixed(1)}, 0)" opacity="0.42">
          <path d="M -100 1220 L 160 880 L 410 1220 Z" fill="${petrolLight}" />
          <path d="M 580 1240 L 860 830 L 1180 1240 Z" fill="${petrolMid}" />
        </g>
        <g transform="translate(${pxFast.toFixed(1)}, 0)" opacity="0.72">
          <path d="M -120 1350 Q 320 1230 680 1320 T 1240 1290 L 1240 1920 L -120 1920 Z" fill="${petrolDeep}" />
        </g>`;
      break;
    }
    case 'abstracto':
    default: {
      sceneLayers = `
        <g transform="translate(${pxSlow.toFixed(1)}, ${pySoft.toFixed(1)})" opacity="0.22">
          <circle cx="220" cy="640" r="240" fill="none" stroke="${amber}" stroke-width="3" />
          <circle cx="860" cy="1120" r="280" fill="none" stroke="${petrolLight}" stroke-width="6" />
          <polygon points="540,420 920,860 540,1300 160,860" fill="none" stroke="${white}" stroke-width="2" opacity="0.35" />
        </g>`;
      break;
    }
  }

  // Partículas ámbar flotando suavemente hacia arriba
  const particlesSvg = PARTICLES.map((p) => {
    const yPos = ((p.y - globalTime * p.speedY) % 1980 + 1980) % 1980 - 30;
    const xPos = p.x + Math.sin(globalTime * 0.9 + p.phase) * p.driftX;
    const alpha = p.baseAlpha * (0.65 + 0.35 * Math.sin(globalTime * 2.1 + p.phase));
    return `<circle cx="${xPos.toFixed(1)}" cy="${yPos.toFixed(1)}" r="${p.r.toFixed(1)}" fill="${amberBright}" opacity="${alpha.toFixed(2)}" />`;
  }).join('');

  // Pulso sutil de luz de escenario al entrar una escena
  const glowOpacity = Math.min(0.24, 0.14 + Math.sin(sceneTime * 1.4) * 0.04);

  return `
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${petrolDeep}" />
      <stop offset="48%" stop-color="${petrol}" />
      <stop offset="100%" stop-color="${petrolDeep}" />
    </linearGradient>
    <radialGradient id="stageGlow" cx="50%" cy="46%" r="48%">
      <stop offset="0%" stop-color="${amber}" stop-opacity="${glowOpacity.toFixed(2)}" />
      <stop offset="65%" stop-color="${petrolLight}" stop-opacity="0.08" />
      <stop offset="100%" stop-color="${petrolDeep}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="1080" height="1920" fill="url(#bgGrad)" />
  <rect x="0" y="0" width="1080" height="1920" fill="url(#stageGlow)" />
  ${sceneLayers}
  <g id="amber-particles">${particlesSvg}</g>`;
}
