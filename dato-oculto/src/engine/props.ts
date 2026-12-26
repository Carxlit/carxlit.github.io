import { IDENTITY } from '../config/identity.js';
import type { PropType } from '../parser/scene-parser.js';
import { clamp, easeOutBack, easeOutCubic } from './math.js';

/**
 * Renderiza el prop de la escena con animación pop y rebote (easeOutBack)
 * y flotación suave continua.
 */
export function renderPropSvg(
  prop: PropType,
  sceneTime: number,
  x = 760,
  y = 760
): string {
  if (prop === 'ninguno') return '';

  const { petrol, petrolDeep, petrolMid, petrolLight, amber, amberBright, amberDark, white } = IDENTITY.palette;

  // Pop & bounce en los primeros 0.42s
  const popProgress = clamp(sceneTime / 0.42, 0, 1);
  const scale = easeOutBack(popProgress, 1.9);
  const opacity = clamp(sceneTime / 0.16, 0, 1);
  const hoverY = Math.sin(sceneTime * 2.6) * 9;
  const wobbleDeg = Math.sin(sceneTime * 1.9) * 2.2;

  let inner = '';

  switch (prop) {
    case 'piramide': {
      inner = `
        <!-- Halo solar -->
        <circle cx="0" cy="-24" r="142" fill="${amber}" opacity="0.14" />
        <circle cx="72" cy="-78" r="34" fill="${amber}" opacity="0.92" />
        <!-- Base de arena -->
        <ellipse cx="0" cy="112" rx="146" ry="22" fill="${petrolDeep}" opacity="0.65" />
        <!-- Cara iluminada -->
        <polygon points="0,-105 -126,108 16,108" fill="${amber}" stroke="${petrolDeep}" stroke-width="5" stroke-linejoin="round" />
        <!-- Cara en sombra -->
        <polygon points="0,-105 16,108 126,108" fill="${amberDark}" stroke="${petrolDeep}" stroke-width="5" stroke-linejoin="round" />
        <!-- Líneas de bloques -->
        <line x1="-32" y1="-50" x2="26" y2="-50" stroke="${petrolDeep}" stroke-width="3" opacity="0.45" />
        <line x1="-64" y1="4" x2="54" y2="4" stroke="${petrolDeep}" stroke-width="3" opacity="0.45" />
        <line x1="-96" y1="56" x2="88" y2="56" stroke="${petrolDeep}" stroke-width="3" opacity="0.45" />
        <!-- Brillo cúspide -->
        <polygon points="0,-105 -20,-70 4,-70" fill="${amberBright}" />`;
      break;
    }
    case 'smartphone': {
      const pulse = 0.7 + 0.3 * Math.sin(sceneTime * 5);
      inner = `
        <circle cx="0" cy="0" r="142" fill="${amber}" opacity="0.13" />
        <!-- Cuerpo del teléfono -->
        <rect x="-78" y="-128" width="156" height="256" rx="28" fill="${petrolDeep}" stroke="${white}" stroke-width="6" />
        <!-- Pantalla -->
        <rect x="-64" y="-108" width="128" height="216" rx="18" fill="${petrolMid}" />
        <!-- Notch / cámara -->
        <rect x="-24" y="-100" width="48" height="10" rx="5" fill="${petrolDeep}" />
        <!-- Interfaz brillante en pantalla -->
        <rect x="-46" y="-68" width="92" height="58" rx="12" fill="${amber}" opacity="${pulse.toFixed(2)}" />
        <circle cx="0" cy="-39" r="16" fill="${petrolDeep}" />
        <rect x="-46" y="8" width="92" height="14" rx="7" fill="${white}" opacity="0.88" />
        <rect x="-46" y="32" width="64" height="12" rx="6" fill="${white}" opacity="0.55" />
        <rect x="-46" y="56" width="80" height="12" rx="6" fill="${amberBright}" opacity="0.7" />
        <!-- Barra inferior -->
        <rect x="-26" y="92" width="52" height="6" rx="3" fill="${white}" opacity="0.8" />`;
      break;
    }
    case 'reloj': {
      const minAngle = (sceneTime * 120) % 360;
      const hourAngle = (sceneTime * 22) % 360;
      inner = `
        <circle cx="0" cy="0" r="142" fill="${amber}" opacity="0.14" />
        <!-- Corona superior -->
        <rect x="-18" y="-142" width="36" height="24" rx="6" fill="${amber}" stroke="${petrolDeep}" stroke-width="4" />
        <!-- Esfera -->
        <circle cx="0" cy="0" r="118" fill="${petrolDeep}" stroke="${amber}" stroke-width="10" />
        <circle cx="0" cy="0" r="98" fill="${white}" />
        <!-- Marcas horarias -->
        ${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]
          .map(
            (deg) =>
              `<line x1="0" y1="-84" x2="0" y2="${deg % 90 === 0 ? -68 : -76}" stroke="${petrolDeep}" stroke-width="${deg % 90 === 0 ? 6 : 3}" stroke-linecap="round" transform="rotate(${deg})" />`
          )
          .join('')}
        <!-- Manecillas animadas -->
        <line x1="0" y1="8" x2="0" y2="-52" stroke="${petrol}" stroke-width="9" stroke-linecap="round" transform="rotate(${hourAngle.toFixed(1)})" />
        <line x1="0" y1="12" x2="0" y2="-74" stroke="${amberDark}" stroke-width="6" stroke-linecap="round" transform="rotate(${minAngle.toFixed(1)})" />
        <circle cx="0" cy="0" r="10" fill="${amber}" stroke="${petrolDeep}" stroke-width="4" />`;
      break;
    }
    case 'linea_tiempo': {
      const sweep = easeOutCubic(clamp((sceneTime - 0.15) / 0.9, 0, 1));
      const barW = 240 * sweep;
      inner = `
        <rect x="-152" y="-92" width="304" height="184" rx="24" fill="${petrolDeep}" stroke="${amber}" stroke-width="4" opacity="0.94" />
        <!-- Eje base -->
        <line x1="-120" y1="12" x2="120" y2="12" stroke="${petrolLight}" stroke-width="10" stroke-linecap="round" />
        <!-- Progreso ámbar -->
        <line x1="-120" y1="12" x2="${(-120 + barW).toFixed(1)}" y2="12" stroke="${amber}" stroke-width="10" stroke-linecap="round" />
        <!-- Nodos -->
        <circle cx="-110" cy="12" r="16" fill="${white}" stroke="${petrolDeep}" stroke-width="5" />
        <circle cx="0" cy="12" r="20" fill="${amber}" stroke="${white}" stroke-width="5" />
        <circle cx="110" cy="12" r="16" fill="${amberBright}" stroke="${petrolDeep}" stroke-width="5" />
        <!-- Etiquetas visuales -->
        <rect x="-132" y="-52" width="52" height="18" rx="6" fill="${white}" opacity="0.85" />
        <rect x="-32" y="-60" width="64" height="22" rx="6" fill="${amber}" />
        <rect x="80" y="-52" width="52" height="18" rx="6" fill="${amberBright}" opacity="0.9" />
        <rect x="-100" y="46" width="200" height="10" rx="5" fill="${petrolLight}" opacity="0.7" />`;
      break;
    }
    case 'globo': {
      const drift = Math.sin(sceneTime * 1.4) * 14;
      inner = `
        <circle cx="0" cy="0" r="138" fill="${amber}" opacity="0.14" />
        <circle cx="0" cy="0" r="112" fill="${petrolMid}" stroke="${white}" stroke-width="6" />
        <!-- Meridianos y paralelos -->
        <ellipse cx="0" cy="0" rx="${(52 + drift * 0.4).toFixed(1)}" ry="110" fill="none" stroke="${amber}" stroke-width="3.5" opacity="0.75" />
        <line x1="-110" y1="0" x2="110" y2="0" stroke="${white}" stroke-width="3" opacity="0.6" />
        <path d="M -95 -46 Q 0 -24 95 -46" fill="none" stroke="${white}" stroke-width="2.5" opacity="0.55" />
        <path d="M -95 46 Q 0 24 95 46" fill="none" stroke="${white}" stroke-width="2.5" opacity="0.55" />
        <!-- Continentes estilizados -->
        <path d="M ${(-58 + drift).toFixed(1)} -42 Q ${(-28 + drift).toFixed(1)} -66 ${(8 + drift).toFixed(1)} -34 Q ${(-12 + drift).toFixed(1)} -4 ${(-50 + drift).toFixed(1)} -12 Z" fill="${amber}" opacity="0.9" />
        <path d="M ${(16 + drift).toFixed(1)} 10 Q ${(58 + drift).toFixed(1)} 2 ${(66 + drift).toFixed(1)} 48 Q ${(24 + drift).toFixed(1)} 64 ${(10 + drift).toFixed(1)} 36 Z" fill="${amberBright}" opacity="0.88" />`;
      break;
    }
    case 'cerebro': {
      const spark = 0.55 + 0.45 * Math.sin(sceneTime * 6.5);
      inner = `
        <circle cx="0" cy="0" r="138" fill="${amber}" opacity="0.14" />
        <!-- Hemisferios estilizados -->
        <path d="M -10 -86 C -78 -90 -114 -38 -96 14 C -108 58 -64 94 -12 82 L -12 -86 Z" fill="${amber}" stroke="${petrolDeep}" stroke-width="6" />
        <path d="M 10 -86 C 78 -90 114 -38 96 14 C 108 58 64 94 12 82 L 12 -86 Z" fill="${amberBright}" stroke="${petrolDeep}" stroke-width="6" />
        <!-- Surcos -->
        <path d="M -68 -24 Q -42 -42 -26 -16" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />
        <path d="M -66 28 Q -40 12 -24 34" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />
        <path d="M 68 -24 Q 42 -42 26 -16" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />
        <path d="M 66 28 Q 40 12 24 34" fill="none" stroke="${petrolDeep}" stroke-width="5" stroke-linecap="round" />
        <!-- Chispas sinápticas -->
        <circle cx="-78" cy="-84" r="10" fill="${white}" opacity="${spark.toFixed(2)}" />
        <circle cx="86" cy="-74" r="8" fill="${white}" opacity="${(1 - spark * 0.4).toFixed(2)}" />
        <circle cx="96" cy="48" r="9" fill="${amberBright}" opacity="${spark.toFixed(2)}" />`;
      break;
    }
    case 'animal': {
      // Búho explorador estilizado (animal genérico emblemático de la marca)
      inner = `
        <circle cx="0" cy="0" r="138" fill="${amber}" opacity="0.13" />
        <!-- Cuerpo -->
        <ellipse cx="0" cy="22" rx="76" ry="88" fill="${petrolLight}" stroke="${white}" stroke-width="5" />
        <!-- Pecho -->
        <ellipse cx="0" cy="48" rx="46" ry="52" fill="${white}" opacity="0.92" />
        <!-- Orejas -->
        <polygon points="-62,-44 -42,-92 -18,-56" fill="${petrolLight}" stroke="${white}" stroke-width="4" />
        <polygon points="62,-44 42,-92 18,-56" fill="${petrolLight}" stroke="${white}" stroke-width="4" />
        <!-- Ojos grandes ámbar -->
        <circle cx="-28" cy="-16" r="24" fill="${white}" stroke="${petrolDeep}" stroke-width="4" />
        <circle cx="28" cy="-16" r="24" fill="${white}" stroke="${petrolDeep}" stroke-width="4" />
        <circle cx="-28" cy="-16" r="12" fill="${amber}" />
        <circle cx="28" cy="-16" r="12" fill="${amber}" />
        <circle cx="-28" cy="-16" r="5" fill="${petrolDeep}" />
        <circle cx="28" cy="-16" r="5" fill="${petrolDeep}" />
        <!-- Pico -->
        <polygon points="-12,4 12,4 0,24" fill="${amber}" stroke="${petrolDeep}" stroke-width="3" />`;
      break;
    }
    case 'grafico_barras': {
      const grow = easeOutCubic(clamp((sceneTime - 0.12) / 0.65, 0, 1));
      const h1 = 68 * grow;
      const h2 = 112 * grow;
      const h3 = 88 * grow;
      const h4 = 166 * grow;
      inner = `
        <rect x="-148" y="-122" width="296" height="244" rx="24" fill="${petrolDeep}" stroke="${amber}" stroke-width="4" opacity="0.95" />
        <!-- Eje X -->
        <line x1="-116" y1="88" x2="116" y2="88" stroke="${white}" stroke-width="5" stroke-linecap="round" />
        <!-- Barras animadas -->
        <rect x="-98" y="${(88 - h1).toFixed(1)}" width="38" height="${h1.toFixed(1)}" rx="8" fill="${petrolLight}" />
        <rect x="-44" y="${(88 - h2).toFixed(1)}" width="38" height="${h2.toFixed(1)}" rx="8" fill="${white}" opacity="0.88" />
        <rect x="10" y="${(88 - h3).toFixed(1)}" width="38" height="${h3.toFixed(1)}" rx="8" fill="${petrolLight}" />
        <rect x="64" y="${(88 - h4).toFixed(1)}" width="38" height="${h4.toFixed(1)}" rx="8" fill="${amber}" />
        <!-- Destello barra ganadora -->
        <circle cx="83" cy="${(88 - h4 - 16).toFixed(1)}" r="8" fill="${amberBright}" opacity="${grow.toFixed(2)}" />`;
      break;
    }
  }

  return `
  <g id="scene-prop-${prop}" opacity="${opacity.toFixed(3)}" transform="translate(${x}, ${(y + hoverY).toFixed(1)}) rotate(${wobbleDeg.toFixed(2)}) scale(${scale.toFixed(3)})">
    ${inner}
  </g>`;
}
