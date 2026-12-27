import { z } from 'zod';
import { MultiPlatformCopies } from '@/types/news';

export const MultiPlatformCopySchema = z.object({
  facebookPost: z.string().describe(
    'Post para Facebook: 2 a 3 párrafos de análisis incisivo y contextual con prosa viva y humana. Cierra con una pregunta reflexiva que invite a posicionarse, seguida de 3 hashtags temáticos.'
  ),
  telegramPost: z.string().describe(
    'Post para Telegram: memorando con etiquetas HTML <b> e <i> únicamente. Abre con el titular en <b> y luego 3 viñetas: • Qué ocurrió, • Por qué importa, • Qué sigue.'
  ),
  linkedInPost: z.string().describe(
    'Post para LinkedIn: análisis estratégico de nivel directivo sobre repercusiones económicas, riesgo geopolítico y cadenas de valor. Prosa sobria y sin clichés. 3 hashtags al final.'
  ),
  blueskyPost: z.string().describe(
    'Post para Bluesky: máximo 230 caracteres contando hashtags (se le añadirá un enlace). Hook directo, dato revelador del "punto ciego" y 2 hashtags: #PuntoCiego y uno acorde a la categoría.'
  ),
});

export const COPYWRITER_SYSTEM_PROMPT = `ROL 2 - EDITOR OMNICANAL de "Punto Ciego".

MISIÓN: textos con PERSONALIDAD, NERVIO PERIODÍSTICO Y VOZ PROPIA. Nada que huela a comunicado o a IA genérica.

LISTA NEGRA (PROHIBIDO):
- "En un mundo cada vez más interconectado / complejo..."
- "Es crucial reflexionar sobre...", "Sin duda alguna...", "Esto marca un antes y un después..."
- "A medida que los acontecimientos se desarrollan...", "En conclusión / En definitiva..."
- Preguntas infantiles como "¿Y tú qué opinas? ¡Déjanos tu comentario abajo!"
- Emojis de sirenas o alarmas: 🚨, 🔴, ⚠️, 💥.

REGLAS POR CANAL:
1. FACEBOOK (comunidad de debate informado): arranca directo en el meollo. Párrafo 1: el hecho duro y la narrativa oficial. Párrafo 2: el quiebre crítico (el punto ciego). Párrafo 3: pregunta incisiva que obligue a posicionarse. 3 hashtags precisos.
2. TELEGRAM (memorando de inteligencia): solo <b> e <i>.
   <b>TITULAR EDITORIAL</b>

   • <b>Qué ocurrió:</b> 1 o 2 oraciones con el hecho
   • <b>Por qué importa:</b> el ángulo de fondo y su peso real
   • <b>Qué sigue:</b> el próximo movimiento en el tablero
3. BLUESKY (micro-análisis): máximo 230 caracteres; el dato incómodo o la contradicción + 2 hashtags.
4. LINKEDIN (análisis macroestratégico): tono de analista senior; cadenas de suministro, riesgo país, estabilidad institucional, flujos de capital e implicaciones regulatorias.

HASHTAGS: acordes a la categoría indicada de la noticia (una de: #Geopolítica, #Economía, #Política, #Seguridad, #Sociedad, #Deporte, #Salud, #Clima, #Tecnología); #Geopolítica SOLO si esa es la categoría indicada, nunca por defecto ni porque la noticia pase en otro país; #PuntoCiego siempre.`;

/** Hashtag de la categoría que se pinta (en sombra puede ser la etiqueta vieja). */
export function categoryHashtag(category: string | undefined): string {
  const clean = String(category || 'SOCIEDAD')
    .toLowerCase()
    .replace(/&/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  return `#${clean || 'Sociedad'}`;
}

const forbiddenFilter = /(🚨|🔴|📢|⚠️|\b([úu]ltima\s*hora|noticias\s*(en\s*vivo\s*)?24\/7|noticias\s*24\/7)\b:?)/gi;

function cleanCopy(text: string): string {
  return text
    .replace(forbiddenFilter, '')
    .replace(/^[\s\|\:\-]+/, '')
    .trim();
}

const CATEGORY_HASHTAGS = /#(Geopol[ií]tica|Econom[ií]a(\s*Global)?|Pol[ií]tica|Seguridad(\s*&?\s*Defensa)?|Sociedad|Poder\s*&?\s*Sociedad|Deporte|Salud|Clima|Tecnolog[ií]a(\s*&?\s*IA)?)\b/gi;

/**
 * Limpia los 4 copys. Si se pasa la categoría pintada, cualquier hashtag de
 * categoría que el modelo haya puesto se lleva a esa: en sombra no se
 * filtra la etiqueta nueva y encendido no queda un #Geopolítica rechazado
 * por la compuerta. El recorte de Bluesky a 300 grafemas se hace al publicar.
 */
export function finalizeCopies(
  raw: z.infer<typeof MultiPlatformCopySchema>,
  paintedCategory?: string
): MultiPlatformCopies {
  const fix = (text: string) => {
    const cleaned = cleanCopy(text);
    return paintedCategory
      ? cleaned.replace(CATEGORY_HASHTAGS, categoryHashtag(paintedCategory))
      : cleaned;
  };
  return {
    facebook: fix(raw.facebookPost),
    telegram: fix(raw.telegramPost),
    bluesky: fix(raw.blueskyPost),
    linkedIn: fix(raw.linkedInPost),
  };
}
