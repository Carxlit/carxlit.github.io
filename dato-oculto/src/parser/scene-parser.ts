import { z } from 'zod';
import { IDENTITY } from '../config/identity.js';
import { normalizeNumbersForSpeech } from '../normalizer/number-normalizer.js';

export const EMOCIONES = ['sorpresa', 'duda', 'risa', 'neutral', 'asombro', 'serio'] as const;
export type Emocion = (typeof EMOCIONES)[number];

export const GESTOS = ['senalar', 'encogerse', 'contar', 'linterna', 'neutral'] as const;
export type Gesto = (typeof GESTOS)[number];

export const PROPS = [
  'piramide',
  'smartphone',
  'reloj',
  'linea_tiempo',
  'globo',
  'cerebro',
  'animal',
  'grafico_barras',
  'ninguno',
] as const;
export type PropType = (typeof PROPS)[number];

export const FONDOS = [
  'desierto',
  'laboratorio',
  'espacio',
  'oceano',
  'ciudad',
  'historia',
  'naturaleza',
  'abstracto',
] as const;
export type FondoType = (typeof FONDOS)[number];

export const ROLES_ESCENA = [
  'gancho',
  'open_loop',
  'metafora',
  'giro',
  'ejemplo',
  'pregunta',
  'cierre',
] as const;
export type RolEscena = (typeof ROLES_ESCENA)[number];

export const FuenteSchema = z.object({
  nombre: z.string().min(2, 'La fuente debe tener nombre'),
  anio: z.number().int().min(1500).max(2100),
  url: z.string().url('La fuente debe incluir una URL verificable'),
  valorVerificado: z.union([z.number(), z.string()]).optional(),
  unidad: z.string().optional(),
});

export const EscenaInputSchema = z.object({
  texto: z.string().min(3, 'Cada escena requiere texto narrado').max(260),
  emocion: z.enum(EMOCIONES).default('neutral'),
  gesto: z.enum(GESTOS).default('neutral'),
  prop: z.enum(PROPS).default('ninguno'),
  fondo: z.enum(FONDOS).default('abstracto'),
  cifraHeroe: z.string().min(1).max(40).optional(),
  subtituloHeroe: z.string().max(60).optional(),
  rol: z.enum(ROLES_ESCENA).optional(),
  heroClipPrompt: z.string().max(240).optional(),
});

export const GuionReelSchema = z.object({
  id: z.string().min(2).regex(/^[a-z0-9-]+$/, 'El id debe ser kebab-case'),
  titulo: z.string().min(4).max(120),
  cifraHeroe: z.string().min(1, 'La cifra héroe es obligatoria desde el segundo 0').max(40),
  subtituloHeroe: z.string().max(60).optional(),
  fuente: FuenteSchema,
  preguntaBinaria: z.string().max(140).optional(),
  hashtags: z.array(z.string()).max(10).optional(),
  velocidadVoz: z
    .string()
    .regex(/^\+(?:2[0-8])%$/, 'La velocidad de Edge TTS debe estar entre +20% y +28%')
    .default(IDENTITY.voice.defaultRate),
  escenas: z.array(EscenaInputSchema).min(5, 'Se requieren al menos 5 escenas').max(20),
});

export type FuenteVerificada = z.infer<typeof FuenteSchema>;
export type EscenaInput = z.infer<typeof EscenaInputSchema>;
export type GuionReelInput = z.infer<typeof GuionReelSchema>;

export interface ParsedScene extends EscenaInput {
  index: number;
  textoOriginal: string;
  textoHablado: string;
  cifraHeroeEfectiva: string;
  subtituloHeroeEfectivo: string;
  palabras: string[];
}

export interface ParsedReelScript extends Omit<GuionReelInput, 'escenas'> {
  escenas: ParsedScene[];
  cierreIncluido: boolean;
  textoCompletoHablado: string;
  duracionEstimadaSeg: number;
}

/**
 * Parsea y valida un JSON de guion sin inventar datos.
 * Garantiza que exista el cierre fijo de @datooculto.global y normaliza las cifras para TTS.
 */
export function parseReelScript(raw: unknown): ParsedReelScript {
  const parsed = GuionReelSchema.parse(raw);

  const hasClosing = parsed.escenas.some((e) =>
    e.texto.toLowerCase().includes('otra cifra que no viste')
  );

  const escenasBase: EscenaInput[] = hasClosing
    ? parsed.escenas
    : [
        ...parsed.escenas,
        {
          texto: IDENTITY.closingLine,
          emocion: 'risa',
          gesto: 'linterna',
          prop: 'ninguno',
          fondo: parsed.escenas[parsed.escenas.length - 1]?.fondo ?? 'abstracto',
          cifraHeroe: parsed.cifraHeroe,
          subtituloHeroe: IDENTITY.handle,
          rol: 'cierre',
        },
      ];

  const escenas: ParsedScene[] = escenasBase.map((escena, index) => {
    const textoOriginal = escena.texto.trim();
    const textoHablado = normalizeNumbersForSpeech(textoOriginal);
    const cifraHeroeEfectiva = escena.cifraHeroe ?? parsed.cifraHeroe;
    const subtituloHeroeEfectivo = escena.subtituloHeroe ?? parsed.subtituloHeroe ?? '';
    const palabras = textoOriginal
      .split(/\s+/)
      .map((w) => w.trim())
      .filter(Boolean);

    return {
      ...escena,
      index,
      textoOriginal,
      textoHablado,
      cifraHeroeEfectiva,
      subtituloHeroeEfectivo,
      palabras,
    };
  });

  const textoCompletoHablado = escenas.map((e) => e.textoHablado).join(' ');
  const totalWords = textoCompletoHablado.split(/\s+/).filter(Boolean).length;
  // Con Edge TTS +24%, la velocidad promedio en español es ~3.2 palabras/segundo
  const duracionEstimadaSeg = Number((totalWords / 3.2).toFixed(1));

  return {
    ...parsed,
    escenas,
    cierreIncluido: true,
    textoCompletoHablado,
    duracionEstimadaSeg,
  };
}
