import { IDENTITY } from '../config/identity.js';

/**
 * Logo oficial de Dato Oculto (@datooculto.global):
 * Ojo blanco con pupila ámbar sobre verde petróleo.
 */
export function renderLogoSvg(opts: {
  x: number;
  y: number;
  scale?: number;
  showText?: boolean;
  pulse?: number;
}): string {
  const { x, y, scale = 1, showText = false, pulse = 0 } = opts;
  const { petrol, petrolDeep, amber, amberBright, white } = IDENTITY.palette;
  const pupilR = 13 + Math.sin(pulse) * 1.2;

  return `
  <g transform="translate(${x}, ${y}) scale(${scale.toFixed(3)})">
    <!-- Medallón verde petróleo -->
    <circle cx="0" cy="0" r="46" fill="${petrol}" stroke="${amber}" stroke-width="3.5" />
    <circle cx="0" cy="0" r="40" fill="${petrolDeep}" opacity="0.6" />
    <!-- Contorno del ojo blanco -->
    <path d="M -32 0 Q 0 -26 32 0 Q 0 26 -32 0 Z" fill="${white}" />
    <!-- Iris y pupila ámbar -->
    <circle cx="0" cy="0" r="${pupilR.toFixed(2)}" fill="${amber}" />
    <circle cx="0" cy="0" r="${(pupilR * 0.48).toFixed(2)}" fill="${petrolDeep}" />
    <!-- Destello -->
    <circle cx="-4.5" cy="-4.5" r="3.4" fill="${amberBright}" />
    <circle cx="5" cy="4" r="1.8" fill="${white}" opacity="0.85" />
    ${
      showText
        ? `<text x="60" y="-4" fill="${white}" font-family="Arial Black, Arial, sans-serif" font-size="24" font-weight="900" letter-spacing="1.5">DATO OCULTO</text>
           <text x="60" y="20" fill="${amber}" font-family="Arial, sans-serif" font-size="18" font-weight="700">${IDENTITY.handle}</text>`
        : ''
    }
  </g>`;
}
