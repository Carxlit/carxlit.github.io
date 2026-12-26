/**
 * Identidad visual y editorial de Dato Oculto (@datooculto.global)
 * Familia de Punto Ciego — paleta propia, sin copiar terceros.
 */
export const IDENTITY = {
  brandName: 'Dato Oculto',
  handle: '@datooculto.global',
  family: 'Punto Ciego',
  closingLine: 'Síguenos: mañana, otra cifra que no viste',
  palette: {
    petrol: '#07332E',
    petrolDeep: '#041F1C',
    petrolMid: '#0B4A43',
    petrolLight: '#12635A',
    amber: '#FFB800',
    amberBright: '#FFD452',
    amberDark: '#C98A00',
    white: '#FFFFFF',
    offWhite: '#EEF6F5',
    black: '#000000',
    skin: '#F2C6A0',
    skinShadow: '#DCA57C',
    hair: '#1A2426',
  },
  video: {
    width: 1080,
    height: 1920,
    fps: 30,
    minDurationSec: 32,
    targetMinSec: 35,
    targetMaxSec: 40,
    maxDurationSec: 45,
  },
  voice: {
    edgeVoice: 'es-MX-JorgeNeural',
    defaultRate: '+24%',
    minRatePct: 20,
    maxRatePct: 28,
  },
} as const;
