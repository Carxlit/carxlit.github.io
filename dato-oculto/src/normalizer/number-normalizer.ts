/**
 * Normalizador de cifras para narración en español (Edge TTS es-MX-JorgeNeural).
 *
 * Reglas:
 * - Convierte cifras con separadores de miles a formato hablado natural:
 *     "28.000" -> "28 mil"
 *     "1.500.000" -> "1,5 millones"
 *     "2.000.000" -> "2 millones"
 *     "2.491" -> "2 mil 491"
 *     "2.075" -> "2 mil 75"
 *     "120.500" -> "120 mil 500"
 * - NUNCA toca años (ej. "en 2007", "año 1969", "2560 a. C.", "del 2024", "entre 1990 y 2020", "30 a. C.").
 * - NUNCA toca porcentajes (ej. "85%", "12,5%", "0.5%", "99 %").
 * - NUNCA inventa ni altera la magnitud de ninguna cifra.
 */

const YEAR_PREFIX_REGEX =
  /\b(?:en|año|años|del|de|desde|hasta|entre|hacia|cerca\s+de|alrededor\s+de|siglo|temporada|verano\s+de|invierno\s+de)\s*$/i;

const YEAR_SUFFIX_REGEX = /^\s*(?:a\.?\s*C\.?|d\.?\s*C\.?|a\.?\s*e\.?\s*c\.?|e\.?\s*c\.?)/i;

const PERCENT_SUFFIX_REGEX = /^\s*%/;

/**
 * Determina si un token numérico corresponde a un año que no debe alterarse.
 */
function isYearContext(fullText: string, matchIndex: number, matchText: string): boolean {
  const before = fullText.slice(Math.max(0, matchIndex - 32), matchIndex);
  const after = fullText.slice(matchIndex + matchText.length, matchIndex + matchText.length + 18);

  // Si lleva a. C. / d. C. después, es año
  if (YEAR_SUFFIX_REGEX.test(after)) return true;

  // Solo los enteros de 4 dígitos sin separador de miles (1000..2199) se consideran años por contexto
  if (/^\d{4}$/.test(matchText)) {
    const val = Number(matchText);
    if (val >= 1000 && val <= 2199) {
      if (YEAR_PREFIX_REGEX.test(before)) return true;
      // Caso "entre 1990 y 2020" -> el segundo año va precedido de "y "
      if (/\b\d{4}\s+y\s*$/i.test(before)) return true;
      // Caso "1969-2007" o "1969–2007"
      if (/\b\d{4}\s*[-–—]\s*$/.test(before) || /^\s*[-–—]\s*\d{4}\b/.test(after)) return true;
    }
  }

  return false;
}

/**
 * Formatea un entero grande (>= 1000) a español hablado natural.
 */
function formatIntegerToSpoken(n: number): string {
  if (!Number.isFinite(n) || n < 1000) return String(n);

  // Miles de millones (>= 1_000_000_000)
  if (n >= 1_000_000_000) {
    const billions = n / 1_000_000_000;
    if (Number.isInteger(billions)) {
      return billions === 1 ? 'mil millones' : `${billions} mil millones`;
    }
    const rounded = Number(billions.toFixed(1));
    if (Math.abs(billions - rounded) < 1e-6) {
      return `${String(rounded).replace('.', ',')} mil millones`;
    }
  }

  // Millones (>= 1_000_000)
  if (n >= 1_000_000) {
    const millions = Math.floor(n / 1_000_000);
    const rem = n % 1_000_000;
    if (rem === 0) {
      return millions === 1 ? 'un millón' : `${millions} millones`;
    }
    // Exact tenth of a million (e.g., 1.500.000 -> 1,5 millones)
    if (rem % 100_000 === 0) {
      const tenth = rem / 100_000;
      return `${millions},${tenth} millones`;
    }
    const remSpoken = formatIntegerToSpoken(rem);
    const head = millions === 1 ? 'un millón' : `${millions} millones`;
    return `${head} ${remSpoken}`;
  }

  // Miles (1000 .. 999_999)
  const thousands = Math.floor(n / 1000);
  const rem = n % 1000;
  const head = thousands === 1 ? 'mil' : `${thousands} mil`;
  if (rem === 0) {
    return head;
  }
  return `${head} ${rem}`;
}

/**
 * Normaliza cifras en un texto para TTS en español sin tocar años ni porcentajes.
 */
export function normalizeNumbersForSpeech(text: string): string {
  if (!text) return '';

  // 1) Coincide con números con separador de miles por punto (ej. 28.000, 2.491, 1.500.000)
  //    o números grandes de 5+ dígitos sin separador (ej. 28000, 1500000)
  //    o números de 4 dígitos que NO sean años cuando van seguidos de unidad (ej. "2491 años" -> "2 mil 491 años")
  const numberRegex = /(?<![\d.,])\d{1,3}(?:\.\d{3})+(?![\d.,])|(?<![\d.,])\d{4,}(?![\d.,])/g;

  return text.replace(numberRegex, (match, offset: number) => {
    const after = text.slice(offset + match.length, offset + match.length + 10);

    // Nunca tocar porcentajes
    if (PERCENT_SUFFIX_REGEX.test(after)) {
      return match;
    }

    // Nunca tocar años
    if (isYearContext(text, offset, match)) {
      return match;
    }

    // Si es un número de 4 dígitos sin puntos, verificar que no parezca año suelto
    // (ej. "2007" sin contexto de año solo se normaliza si viene con puntos como "2.075" o si tiene 5+ dígitos o si va seguido de "años/kilómetros/metros/veces/personas/dólares")
    if (/^\d{4}$/.test(match)) {
      const val = Number(match);
      const hasQuantityUnit =
        /^\s+(?:años|meses|días|horas|minutos|segundos|metros|kilómetros|km|millas|gramos|kilos|toneladas|litros|veces|personas|habitantes|especies|estrellas|planetas|dólares|euros|pesos|grados|calorías)\b/i.test(
          after
        );
      if (val >= 1000 && val <= 2199 && !hasQuantityUnit) {
        return match;
      }
    }

    const numericValue = Number(match.replace(/\./g, ''));
    if (!Number.isFinite(numericValue) || numericValue < 1000) {
      return match;
    }

    return formatIntegerToSpoken(numericValue);
  });
}
