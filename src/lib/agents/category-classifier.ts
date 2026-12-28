/**
 * Punto Ciego — clasificador editorial determinista (taxonomía de 9 etiquetas).
 *
 * TAXONOMÍA NUEVA ENCENDIDA (2026-12-28, orden de Carlos tras ver
 * GEOPOLÍTICA en una nevada en Cachemira y en un accidente familiar):
 * la categoría que se guarda y se pinta es la nueva validada. El modo
 * sombra ya no es el defecto — el workflow nunca cableó la variable, así
 * que la sombra pintó legacy indefinidamente. Solo vuelve la sombra con
 * `CATEGORY_SHADOW_MODE=1` explícito en el entorno.
 *
 * Regla de oro: la categoría sale del HECHO (titular + bajada), nunca del feed.
 * El feed solo aporta una pista débil (`feedHint`) que jamás puede crear
 * GEOPOLÍTICA ni pisar un dominio duro (deporte, salud, clima, tecnología).
 *
 * GEOPOLÍTICA exige evidencia en el texto, las tres piezas revisables:
 *   1. actor estatal (país/gobierno/bloque/organismo entre Estados), y
 *   2. acción de poder entre Estados (sanción, invasión, diplomacia, bloqueo,
 *      disputa territorial, control de un recurso estratégico…), y
 *   3. que esa sea la noticia principal, no el telón de fondo.
 * Si falta alguna: se degrada a la categoría del hecho o a SOCIEDAD.
 * Fallback seguro: SOCIEDAD. Nunca GEOPOLÍTICA por defecto.
 */

export const EDITORIAL_CATEGORIES = [
  'GEOPOLÍTICA',
  'ECONOMÍA',
  'POLÍTICA',
  'SEGURIDAD',
  'SOCIEDAD',
  'DEPORTE',
  'SALUD',
  'CLIMA',
  'TECNOLOGÍA',
] as const;

export type EditorialCategory = (typeof EDITORIAL_CATEGORIES)[number];

/** Categorías que sí entran en el balance/cupo diario de la sala autónoma. */
export const CORE_EDITORIAL_CATEGORIES: EditorialCategory[] = [
  'GEOPOLÍTICA',
  'ECONOMÍA',
  'POLÍTICA',
  'SEGURIDAD',
  'SOCIEDAD',
];

/** Lo publicado antes no se reescribe: se mapea solo para mostrar/agrupar. */
export const LEGACY_CATEGORY_MAP: Record<string, EditorialCategory> = {
  'GEOPOLÍTICA': 'GEOPOLÍTICA',
  'ECONOMÍA GLOBAL': 'ECONOMÍA',
  'PODER & SOCIEDAD': 'SOCIEDAD',
  'SEGURIDAD & DEFENSA': 'SEGURIDAD',
  'TECNOLOGÍA & IA': 'TECNOLOGÍA',
  mundo: 'SOCIEDAD',
  economia: 'ECONOMÍA',
  deportes: 'DEPORTE',
  tecnologia: 'TECNOLOGÍA',
  seguridad: 'SEGURIDAD',
  insolito: 'SOCIEDAD',
};

/** Color de acento por sección (Reel/portada). Rojo queda solo para GEOPOLÍTICA. */
export const CATEGORY_ACCENTS: Record<EditorialCategory, string> = {
  'GEOPOLÍTICA': '#ef4444',
  'ECONOMÍA': '#22c55e',
  'POLÍTICA': '#a78bfa',
  'SEGURIDAD': '#f59e0b',
  'SOCIEDAD': '#f472b6',
  'DEPORTE': '#fb923c',
  'SALUD': '#2dd4bf',
  'CLIMA': '#38bdf8',
  'TECNOLOGÍA': '#818cf8',
};

export interface CategoryInput {
  title: string;
  snippet?: string;
  /** Pista del feed/radar. Débil: desempata, no decide. */
  feedHint?: string;
}

export interface CategoryResult {
  category: EditorialCategory;
  confidence: 'alta' | 'media' | 'baja';
  /** Motivo auditable, para log: qué regla disparó y con qué evidencia. */
  reason: string;
  geopoliticsEvidence: {
    stateActors: string[];
    powerActions: string[];
    territoryOrResource: string[];
    passesGate: boolean;
  };
}

const norm = (s: string): string =>
  ` ${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ')} `;

const hits = (text: string, patterns: string[]): string[] =>
  patterns.filter((p) => text.includes(` ${p} `) || text.includes(` ${p}s `));

/* ------------------------------------------------------------------ */
/* Evidencia geopolítica                                               */
/* ------------------------------------------------------------------ */

/** Países y bloques que cuentan como actor estatal. Un gentilicio solo NO basta. */
const STATE_ACTORS = [
  'estados unidos', 'eeuu', 'ee uu', 'washington', 'china', 'pekin', 'rusia', 'moscu',
  'ucrania', 'kiev', 'israel', 'iran', 'teheran', 'venezuela', 'caracas', 'colombia',
  'bogota', 'mexico', 'brasil', 'brasilia', 'argentina', 'buenos aires', 'chile',
  'peru', 'ecuador', 'bolivia', 'cuba', 'la habana', 'nicaragua', 'el salvador',
  'guatemala', 'panama', 'republica dominicana', 'haiti', 'espana', 'madrid',
  'reino unido', 'londres', 'francia', 'paris', 'alemania', 'berlin', 'italia',
  'union europea', 'otan', 'nato', 'onu', 'naciones unidas', 'oea', 'celac',
  'corea del norte', 'corea del sur', 'japon', 'india', 'pakistan', 'turquia',
  'arabia saudita', 'qatar', 'egipto', 'taiwan', 'filipinas', 'vietnam',
  'south africa', 'sudafrica', 'nigeria', 'sudan', 'congo', 'etiopia', 'siria',
  'libano', 'yemen', 'gaza', 'palestina', 'hungria', 'polonia', 'canada', 'australia',
  // English feeds
  'united states', 'russia', 'ukraine', 'brazil', 'mexico', 'spain', 'france',
  'germany', 'italy', 'european union', 'united nations', 'north korea',
  'south korea', 'japan', 'saudi arabia', 'egypt', 'philippines', 'ethiopia',
  'syria', 'lebanon', 'hungary', 'poland',
];

/** Acción de poder ENTRE Estados. Sin esto no hay geopolítica, haya países o no. */
const POWER_ACTIONS = [
  'sanciones', 'sancion', 'embargo', 'bloqueo', 'invasion', 'invade', 'invadio',
  'guerra', 'bombardeo', 'bombardea', 'misil', 'misiles', 'ataque militar',
  'alto el fuego', 'tregua', 'tratado', 'acuerdo de paz', 'diplomacia',
  'relaciones diplomaticas', 'rompe relaciones', 'expulsa', 'expulsion de diplomaticos',
  'embajador', 'canciller', 'cumbre', 'negociaciones de paz', 'disputa territorial',
  'reclama el territorio', 'anexion', 'anexa', 'ocupacion', 'ocupa', 'frontera',
  'espacio aereo', 'aguas territoriales', 'soberania', 'intervencion militar',
  'despliegue militar', 'ejercicios militares', 'armas nucleares', 'disuasion',
  'venta de armas', 'ayuda militar', 'aranceles a', 'guerra comercial',
  'restricciones a las exportaciones', 'control de exportaciones', 'veto en la onu',
  'consejo de seguridad', 'boicot oficial', 'reconoce como estado',
  // English
  'sanctions', 'invasion', 'invades', 'war', 'airstrike', 'missile', 'ceasefire',
  'treaty', 'peace deal', 'diplomatic', 'expels', 'ambassador', 'summit',
  'territorial dispute', 'annexation', 'occupation', 'sovereignty',
  'military aid', 'arms sales', 'trade war', 'export controls', 'tariffs on',
  'security council',
];

const TERRITORY_OR_RESOURCE = [
  'territorio', 'frontera', 'isla', 'estrecho', 'canal de panama', 'esequibo',
  'malvinas', 'gibraltar', 'petroleo', 'gas natural', 'litio', 'tierras raras',
  'semiconductores', 'chips', 'uranio', 'oro', 'cobre', 'agua', 'rio',
  'oil', 'natural gas', 'lithium', 'rare earths', 'semiconductors', 'uranium',
];

/* ------------------------------------------------------------------ */
/* Dominios duros: si el hecho es esto, no es geopolítica de fondo     */
/* ------------------------------------------------------------------ */

const DOMAIN_PATTERNS: Record<Exclude<EditorialCategory, 'GEOPOLÍTICA' | 'SOCIEDAD'>, string[]> = {
  DEPORTE: [
    'futbol', 'gol', 'mundial', 'olimpico', 'olimpicos', 'olimpiadas', 'atleta',
    'velocista', 'maraton', 'tenis', 'ciclismo', 'boxeo', 'baloncesto', 'beisbol',
    'formula 1', 'gran premio', 'liga', 'campeonato', 'torneo', 'medalla',
    'dopaje', 'enhanced games', 'juegos olimpicos', 'seleccion', 'delantero',
    'arquero', 'entrenador', 'football', 'soccer', 'athlete', 'sprinter',
    'olympic', 'olympics', 'medal', 'doping', 'world cup', 'championship',
  ],
  SALUD: [
    'dengue', 'virus', 'brote', 'epidemia', 'pandemia', 'vacuna', 'vacunacion',
    'hospital', 'clinica', 'pacientes', 'cancer', 'diabetes', 'oms',
    'organizacion mundial de la salud', 'gripe', 'sarampion', 'ebola',
    'medicamento', 'medicamentos', 'salud publica', 'casos de', 'contagios',
    'outbreak', 'vaccine', 'hospital', 'patients', 'disease', 'who',
  ],
  CLIMA: [
    'huracan', 'terremoto', 'sismo', 'tsunami', 'inundacion', 'inundaciones',
    'sequia', 'ola de calor', 'incendio forestal', 'incendios forestales',
    'erupcion', 'volcan', 'cambio climatico', 'emisiones', 'cop', 'lluvias',
    'deslizamiento', 'nevada', 'nieve', 'tormenta invernal', 'ola de frio',
    'alud', 'avalancha', 'granizo', 'helada', 'temporal', 'tormenta',
    'hurricane', 'earthquake', 'flood', 'drought', 'heatwave',
    'wildfire', 'climate change', 'emissions', 'snowfall', 'blizzard',
  ],
  'TECNOLOGÍA': [
    'inteligencia artificial', 'ia', 'openai', 'chatgpt', 'google', 'apple',
    'microsoft', 'meta', 'nvidia', 'chip', 'chips', 'semiconductores',
    'telefono', 'celular', 'aplicacion', 'red social', 'algoritmo', 'robot',
    'internet', 'satelite', 'cohete', 'espacio', 'artificial intelligence',
    'smartphone', 'app', 'algorithm', 'rocket', 'satellite',
  ],
  'ECONOMÍA': [
    'inflacion', 'precios', 'bolsa', 'mercados', 'dolar', 'peso', 'euro',
    'banco central', 'tasa de interes', 'tasas de interes', 'empleo',
    'desempleo', 'salario', 'salarios', 'deuda', 'deficit', 'pib', 'recesion',
    'petroleo', 'precio del petroleo', 'gasolina', 'alimentos', 'canasta',
    'pensiones', 'impuestos', 'presupuesto', 'inversion', 'exportaciones',
    'importaciones', 'inflation', 'stock market', 'central bank',
    'interest rate', 'unemployment', 'oil prices', 'recession',
  ],
  'POLÍTICA': [
    'elecciones', 'eleccion', 'votos', 'votacion', 'congreso', 'senado',
    'camara de representantes', 'presidente', 'presidenta', 'gobierno',
    'ministro', 'ministra', 'decreto', 'reforma', 'corrupcion', 'fiscalia',
    'corte suprema', 'tribunal', 'juicio', 'protestas', 'manifestantes',
    'golpe de estado', 'renuncia', 'destitucion', 'alcalde', 'gobernador',
    'election', 'elections', 'congress', 'senate', 'president', 'government',
    'corruption', 'supreme court', 'protests', 'coup',
  ],
  SEGURIDAD: [
    'asesinato', 'homicidio', 'homicidios', 'sicario', 'narcotrafico',
    'cartel', 'droga', 'cocaina', 'secuestro', 'rehenes', 'atentado',
    'terrorista', 'terrorismo', 'banda criminal', 'pandilla', 'robo',
    'extorsion', 'policia', 'capturado', 'capturan', 'masacre',
    'ciberataque', 'ransomware', 'filtracion de datos', 'hackers',
    'murder', 'cartel', 'kidnapping', 'hostages', 'terrorist', 'police',
    'cyberattack', 'ransomware', 'data breach',
  ],
};

export function geopoliticsEvidence(title: string, snippet = ''): CategoryResult['geopoliticsEvidence'] {
  const text = norm(`${title} ${snippet}`);
  const stateActors = [...new Set(hits(text, STATE_ACTORS))];
  const powerActions = [...new Set(hits(text, POWER_ACTIONS))];
  const territoryOrResource = [...new Set(hits(text, TERRITORY_OR_RESOURCE))];
  // Compuerta: acción de poder + (2 actores | 1 actor y territorio/recurso |
  // 1 actor y acción inequívocamente interestatal).
  const hardAction = powerActions.some((a) =>
    ['sanciones', 'sanctions', 'embargo', 'invasion', 'invades', 'anexion', 'annexation',
     'disputa territorial', 'territorial dispute', 'guerra comercial', 'trade war',
     'rompe relaciones', 'expulsion de diplomaticos', 'consejo de seguridad',
     'security council', 'aranceles a', 'tariffs on'].includes(a));
  const passesGate =
    powerActions.length > 0 &&
    (stateActors.length >= 2 ||
      (stateActors.length >= 1 && territoryOrResource.length > 0) ||
      (stateActors.length >= 1 && hardAction));
  return { stateActors, powerActions, territoryOrResource, passesGate };
}

function domainScores(title: string, snippet: string): Map<EditorialCategory, number> {
  const t = norm(title);
  const s = norm(snippet);
  const scores = new Map<EditorialCategory, number>();
  (Object.keys(DOMAIN_PATTERNS) as (keyof typeof DOMAIN_PATTERNS)[]).forEach((cat) => {
    const score = hits(t, DOMAIN_PATTERNS[cat]).length * 2 + hits(s, DOMAIN_PATTERNS[cat]).length;
    if (score > 0) scores.set(cat, score);
  });
  return scores;
}

export function classifyCategory(input: CategoryInput): CategoryResult {
  const title = input.title || '';
  const snippet = input.snippet || '';
  const evidence = geopoliticsEvidence(title, snippet);
  const scores = domainScores(title, snippet);
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [topCat, topScore] = ranked[0] ?? [undefined, 0];

  // 1) Dominio duro manda, salvo que la acción de poder entre Estados sea
  //    el hecho principal (p. ej. sanciones a atletas de un país por invasión).
  const hardDomain: EditorialCategory[] = ['DEPORTE', 'SALUD', 'CLIMA', 'TECNOLOGÍA'];
  if (topCat && hardDomain.includes(topCat) && topScore >= 2 && !evidence.passesGate) {
    return { category: topCat, confidence: 'alta', reason: `dominio-duro:${topCat}`, geopoliticsEvidence: evidence };
  }
  if (topCat && hardDomain.includes(topCat) && topScore >= 4 && evidence.powerActions.length === 0) {
    return { category: topCat, confidence: 'alta', reason: `dominio-duro-sin-accion-de-poder:${topCat}`, geopoliticsEvidence: evidence };
  }

  // 2) Geopolítica solo con compuerta completa. Economía/política internas
  //    con un país mencionado no pasan: falta el segundo actor o la acción.
  if (evidence.passesGate) {
    // Excepción de bolsillo: si el titular es mercado/precios y la acción de
    // poder es solo telón, gana ECONOMÍA (la cifra oculta que le duele a la gente).
    const ecoScore = scores.get('ECONOMÍA') ?? 0;
    const titleEco = hits(norm(title), DOMAIN_PATTERNS['ECONOMÍA']).length;
    if (ecoScore >= 4 && titleEco >= 2 && !evidence.powerActions.some((a) => a.includes('arancel') || a.includes('tariff') || a.includes('sancion') || a.includes('sanction'))) {
      return { category: 'ECONOMÍA', confidence: 'media', reason: 'bolsillo-sobre-telon-geopolitico', geopoliticsEvidence: evidence };
    }
    return {
      category: 'GEOPOLÍTICA',
      confidence: 'alta',
      reason: `compuerta:actores=[${evidence.stateActors.join(',')}] accion=[${evidence.powerActions.join(',')}]`,
      geopoliticsEvidence: evidence,
    };
  }

  // 3) Resto de dominios por puntaje. La pista del feed solo desempata (+1)
  //    y nunca puede introducir GEOPOLÍTICA.
  if (input.feedHint) {
    const hint = LEGACY_CATEGORY_MAP[input.feedHint] ??
      (EDITORIAL_CATEGORIES.includes(input.feedHint as EditorialCategory) ? (input.feedHint as EditorialCategory) : undefined);
    if (hint && hint !== 'GEOPOLÍTICA' && hint !== 'SOCIEDAD') {
      scores.set(hint, (scores.get(hint) ?? 0) + 1);
    }
  }
  const reranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (reranked[0] && reranked[0][1] >= 2) {
    return { category: reranked[0][0], confidence: reranked[0][1] >= 4 ? 'alta' : 'media', reason: `puntaje:${reranked[0][0]}=${reranked[0][1]}`, geopoliticsEvidence: evidence };
  }

  // 4) Fallback seguro. Sociedad/Actualidad, jamás Geopolítica.
  return { category: 'SOCIEDAD', confidence: 'baja', reason: 'fallback-seguro:sociedad', geopoliticsEvidence: evidence };
}

/**
 * Validación posterior al modelo (defensa en profundidad): si el LLM o el
 * radar proponen GEOPOLÍTICA sin evidencia en el texto, se rechaza y se
 * degrada a la categoría del hecho. Úsese en finalizeBrief y antes de
 * renderizar Reel/portada (displayCategory).
 */
export function validateCategory(
  proposed: string | undefined,
  input: CategoryInput,
): CategoryResult & { accepted: boolean } {
  const classified = classifyCategory(input);
  const normalized = proposed
    ? (LEGACY_CATEGORY_MAP[proposed] ?? (EDITORIAL_CATEGORIES.includes(proposed as EditorialCategory) ? (proposed as EditorialCategory) : undefined))
    : undefined;

  if (!normalized) return { ...classified, accepted: false, reason: `propuesta-invalida:${proposed ?? 'vacia'} -> ${classified.reason}` };
  if (normalized === 'GEOPOLÍTICA' && !classified.geopoliticsEvidence.passesGate) {
    return { ...classified, accepted: false, reason: `geopolitica-rechazada-sin-evidencia -> ${classified.reason}` };
  }
  if (normalized === classified.category) return { ...classified, accepted: true };
  // El modelo puede afinar entre categorías no geopolíticas si hay señal débil;
  // con señal fuerte del hecho, manda el clasificador.
  if (classified.confidence === 'alta') {
    return { ...classified, accepted: false, reason: `hecho-manda:${classified.reason} (propuesta ${normalized})` };
  }
  return { ...classified, category: normalized, confidence: 'media', accepted: true, reason: `propuesta-aceptada:${normalized}` };
}

/** Etiqueta que se pinta en Reel/portada/caption: nunca la cruda sin validar. */
export function displayCategory(news: { category?: string; headline?: string; originalTitle?: string; subHeadline?: string }): EditorialCategory {
  return validateCategory(news.category, {
    title: news.originalTitle || news.headline || '',
    snippet: news.subHeadline || '',
  }).category;
}

/** Fragmento de prompt para la mesa editorial (sustituye cualquier lista vieja). */
export const CATEGORY_PROMPT_ES = `CATEGORÍA (una sola, la del hecho principal; piensa en una persona de 45+ en Latinoamérica que lee la etiqueta en 1 segundo):
- GEOPOLÍTICA: SOLO poder entre Estados: guerra/invasión, sanciones, embargo, diplomacia, disputa de territorio/frontera, control de un recurso estratégico, bloqueos, tratados entre países. Exige nombrar en "categoryEvidence" al menos un actor estatal Y una acción de poder entre Estados presentes en el dossier. Que la noticia pase en otro país, o mencione un país, NO la hace geopolítica.
- ECONOMÍA: el bolsillo: precios, inflación, dólar, empleo, salarios, pensiones, deuda, mercados, precio del petróleo/gasolina.
- POLÍTICA: poder dentro de un país: elecciones, congreso, presidente, gobierno, corrupción, tribunales, protestas contra el gobierno.
- SEGURIDAD: crimen y orden: homicidios, narcotráfico, secuestros, atentados, bandas, policía, ciberataques criminales.
- SOCIEDAD: vida cotidiana y cultura: educación, vivienda, migración como historia humana, accidentes, religión, farándula, cultura. Es también la categoría de respaldo si ninguna otra calza.
- DEPORTE: competencia, atletas, ligas, mundiales, olímpicos, dopaje. La muerte o lesión de un deportista es DEPORTE, nunca geopolítica.
- SALUD: enfermedades, brotes, hospitales, vacunas, cifras oficiales de salud vs realidad.
- CLIMA: huracanes, terremotos, inundaciones, sequías, incendios, cambio climático.
- TECNOLOGÍA: IA, celulares, plataformas, chips como producto, internet, espacio.
Si dudas entre GEOPOLÍTICA y otra, elige la otra. Nunca uses GEOPOLÍTICA como comodín de "internacional".`;

/* ------------------------------------------------------------------ */
/* Modo sombra: clasificar y loguear sin cambiar lo que se pinta       */
/* ------------------------------------------------------------------ */

/**
 * ¿Sombra activa? Por defecto NO: taxonomía nueva encendida desde
 * 2026-12-28. Solo vuelve con `CATEGORY_SHADOW_MODE=1|true|on|si`
 * explícito, o con `CATEGORY_SHADOW_UNTIL` futuro definido a propósito.
 */
export function categoryShadowMode(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): boolean {
  const flag = (env.CATEGORY_SHADOW_MODE || '').trim().toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(flag)) return false;
  if (['1', 'true', 'on', 'si', 'sí'].includes(flag)) return true;
  const until = env.CATEGORY_SHADOW_UNTIL ? Date.parse(env.CATEGORY_SHADOW_UNTIL) : NaN;
  if (Number.isFinite(until)) return Date.now() < until;
  return false;
}

/** Etiqueta vieja llevada a la taxonomía nueva solo para comparar/contar. */
export function mappedCategory(category: string | undefined): EditorialCategory {
  if (!category) return 'SOCIEDAD';
  return LEGACY_CATEGORY_MAP[category] ??
    (EDITORIAL_CATEGORIES.includes(category as EditorialCategory) ? (category as EditorialCategory) : 'SOCIEDAD');
}

/** ¿La etiqueta vieja (mapeada) y la nueva cuentan historias distintas? */
export function categoryDiffers(legacy: string | undefined, next: EditorialCategory): boolean {
  return mappedCategory(legacy) !== next;
}

const shadowLogSeen = new Set<string>();

/**
 * Una línea auditable por diferencia: `grep CategoryShadow` da la lista
 * viejo→nuevo para revisar antes de encender. Con `dedupeKey` (render de
 * Reel/portada, que puede repetirse por historia) no repite la misma línea.
 */
export function logCategoryShadow(args: {
  stage: string;
  legacy: string | undefined;
  next: EditorialCategory;
  confidence?: string;
  reason?: string;
  title?: string;
  dedupeKey?: string;
}): boolean {
  if (!categoryDiffers(args.legacy, args.next)) return false;
  if (args.dedupeKey) {
    if (shadowLogSeen.has(args.dedupeKey)) return false;
    if (shadowLogSeen.size > 5000) shadowLogSeen.clear();
    shadowLogSeen.add(args.dedupeKey);
  }
  console.log(
    `[CategoryShadow] stage=${args.stage} legacy=${JSON.stringify(args.legacy ?? '')} ` +
    `legacyMapped=${JSON.stringify(mappedCategory(args.legacy))} new=${JSON.stringify(args.next)} ` +
    `confidence=${args.confidence ?? ''} reason=${JSON.stringify(args.reason ?? '')} ` +
    `title=${JSON.stringify((args.title || '').slice(0, 140))}`
  );
  return true;
}

export interface ResolvedCategory {
  /** Categoría que se guarda/pinta: la vieja en sombra, la nueva encendida. */
  category: string;
  /** Categoría de la taxonomía nueva (la que se está midiendo en sombra). */
  shadowCategory: EditorialCategory;
  shadow: boolean;
  differs: boolean;
  confidence: CategoryResult['confidence'];
  reason: string;
  accepted: boolean;
}

/**
 * Punto único de decisión sombra/encendido para scout y director:
 * valida la propuesta (o clasifica el hecho) con la taxonomía nueva,
 * loguea la diferencia y devuelve qué categoría se guarda de verdad.
 */
export function resolveCategory(args: {
  stage: string;
  /** Etiqueta que hoy se pintaría (feed en el scout, radar en el director). */
  legacyCategory: string | undefined;
  /** Propuesta del modelo, si la hay; si no, clasifica el hecho. */
  proposed?: string;
  title: string;
  snippet?: string;
  feedHint?: string;
  /** Solo para tests: fuerza sombra sí/no sin tocar el entorno. */
  shadow?: boolean;
}): ResolvedCategory {
  const shadow = args.shadow ?? categoryShadowMode();
  const validated = validateCategory(args.proposed ?? args.legacyCategory, {
    title: args.title,
    snippet: args.snippet,
    feedHint: args.feedHint,
  });
  const differs = categoryDiffers(args.legacyCategory, validated.category);
  if (shadow) {
    logCategoryShadow({
      stage: args.stage,
      legacy: args.legacyCategory,
      next: validated.category,
      confidence: validated.confidence,
      reason: validated.reason,
      title: args.title,
    });
  }
  return {
    category: shadow ? (args.legacyCategory || validated.category) : validated.category,
    shadowCategory: validated.category,
    shadow,
    differs,
    confidence: validated.confidence,
    reason: validated.reason,
    accepted: validated.accepted,
  };
}

/**
 * Etiqueta que se pinta en Reel/portada/generator: en sombra, la cruda de
 * siempre (sin cambiar nada visible) pero logueando la diferencia una vez
 * por historia; encendida, `displayCategory()` validada (defensa en
 * profundidad: ni una etiqueta vieja en cola sale como GEOPOLÍTICA falsa).
 */
export function paintedCategory(
  news: { id?: string; originalUrl?: string; category?: string; headline?: string; originalTitle?: string; subHeadline?: string },
  shadow: boolean = categoryShadowMode()
): string {
  const next = displayCategory(news);
  if (!shadow) return next;
  logCategoryShadow({
    stage: 'render',
    legacy: news.category,
    next,
    title: news.originalTitle || news.headline || '',
    dedupeKey: `render:${news.id || news.originalUrl || news.headline || ''}:${news.category || ''}->${next}`,
  });
  return news.category || 'ACTUALIDAD';
}
