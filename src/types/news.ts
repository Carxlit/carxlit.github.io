/**
 * Taxonomía editorial vigente: 9 etiquetas, una palabra clara cada una.
 * GEOPOLÍTICA solo con evidencia de poder entre Estados (ver
 * category-classifier.ts); fallback seguro SOCIEDAD, nunca GEOPOLÍTICA.
 */
export type EditorialCategory =
  | 'GEOPOLÍTICA'
  | 'ECONOMÍA'
  | 'POLÍTICA'
  | 'SEGURIDAD'
  | 'SOCIEDAD'
  | 'DEPORTE'
  | 'SALUD'
  | 'CLIMA'
  | 'TECNOLOGÍA';

/**
 * Etiquetas anteriores: siguen existiendo en lo ya publicado/en cola y,
 * durante el modo sombra (CATEGORY_SHADOW_MODE), en lo que se pinta.
 * No se re-etiqueta el histórico; se agrupa con LEGACY_CATEGORY_MAP.
 */
export type LegacyCategory =
  | 'ECONOMÍA GLOBAL'
  | 'PODER & SOCIEDAD'
  | 'SEGURIDAD & DEFENSA'
  | 'TECNOLOGÍA & IA'
  | 'mundo'
  | 'tecnologia'
  | 'deportes'
  | 'economia'
  | 'insolito'
  | 'seguridad';

// Sin `| string`: ese comodín dejaba pasar cualquier etiqueta heredada del
// feed o inventada por el modelo. Lo libre va en campos aparte (feedHint).
export type NewsCategory = EditorialCategory | LegacyCategory;

export interface StoryUpdateInfo {
  id: string;
  slug: string;
  title: string;
  headline: string;
  summary: string;
  rawImageUrl?: string;
  publishedAt?: string;
  reason?: string;
}

export interface RawArticle {
  id: string;
  title: string;
  link: string;
  pubDate: string;
  contentSnippet: string;
  sourceName: string;
  category: NewsCategory;
  /** Auditoría de clasificación (no se pinta): regla que clasificó el hecho */
  categoryReason?: string;
  categoryConfidence?: 'alta' | 'media' | 'baja';
  /** Categoría cruda del feed: pista débil, ya no se hereda como categoría */
  feedHint?: string;
  /** Categoría nueva medida en modo sombra (la pintada sigue siendo `category`) */
  shadowCategory?: EditorialCategory;
  imageUrl?: string;
  urgencyScore?: number;
  geopoliticalImpact?: number;
  /** Cuántos medios publicaron el mismo hecho en la ronda del Scout */
  coverageCount?: number;
  /** Fuente de primer nivel (agencia o medio de referencia): un hecho grave suyo no necesita segunda confirmación */
  tier1?: boolean;
  /** Video del hecho ya encontrado al elegir la historia */
  video?: NewsVideo;
  /** Si actualiza una noticia grave ya publicada: slug del artículo original */
  updateOf?: string;
  /** Contexto de la noticia original para que la mesa editorial cuente solo lo nuevo */
  updateOriginal?: StoryUpdateInfo;
}

export interface MultiPlatformCopies {
  facebook: string; // 2-3 párrafos de contexto + pregunta reflexiva
  telegram: string; // Formato ejecutivo con viñetas HTML
  linkedIn: string; // Análisis macroeconómico/estratégico
  bluesky: string; // Micro-análisis con gancho y hashtags (<300 caracteres para AT Protocol)
  x?: string; // Opcional (deprecado)
}

export interface ProcessedNews {
  id: string;
  originalUrl: string;
  originalTitle: string;
  sourceName: string;
  category: NewsCategory;
  /** Auditoría de clasificación (no se pinta); ver RawArticle */
  categoryReason?: string;
  categoryConfidence?: 'alta' | 'media' | 'baja';
  feedHint?: string;
  shadowCategory?: EditorialCategory;
  urgencyScore: number; // 60-99
  headline: string; // Titular corto en mayúsculas para la imagen
  subHeadline: string; // Bajada de título para la imagen
  blindSpotAngle?: string; // Lo que otros medios pasan por alto
  facebookPost: string; // Texto completo para Facebook
  xPost?: string; // Hook directo de alto impacto (<240 caracteres) para X
  telegramPost?: string; // Briefing ejecutivo estructurado para Telegram
  linkedInPost?: string; // Análisis estratégico y geopolítico para LinkedIn
  blueskyPost?: string; // Post analítico para Bluesky
  copies?: MultiPlatformCopies; // Conjunto unificado de copies
  cardImageUrl?: string; // Ruta de la imagen editorial generada
  instagramCardUrl?: string; // Versión vertical 4:5 (1080×1350) para Instagram
  reelCoverUrl?: string; // Portada 9:16 del Reel (cuadrícula del perfil de Instagram)
  videoScript?: VideoScript; // Guion del Reel narrado
  rawImageUrl?: string;
  /** Créditos de las fotos de licencia libre usadas en el Reel (autor · licencia · origen) */
  photoCredits?: string[];
  sourceVideo?: NewsVideo; // Video real del hecho (YouTube) para incrustar en el artículo
  /** Fondo de video licenciado (temático, NO es el hecho) elegido para el Reel; ver background-footage.ts */
  backgroundFootage?: LicensedBackgroundFootage;
  instagramPermalink?: string; // Enlace del Reel publicado (se muestra en el artículo)
  /** Si esta historia es actualización de una anterior, slug del artículo original */
  updateOf?: string;
  publishedAt?: string;
  facebookPostId?: string;
  telegramMessageId?: string;
  xTweetId?: string;
  linkedInPostId?: string;
  blueskyPostId?: string;
  article?: NewsArticle; // Artículo completo para el sitio web
  articleUrl?: string; // URL pública del artículo (se adjunta en los posts si está en línea)
  status: 'pending' | 'approved' | 'published' | 'rejected';
  createdAt: string;
}

export interface NewsArticle {
  slug: string;
  title: string;
  dek: string;
  keyFacts: string[];
  sections: { heading: string; paragraphs: string[] }[];
  tags: string[];
  sources: { name: string; title: string; url: string }[];
  wordCount: number;
}

export interface NewsVideo {
  provider: 'youtube';
  id: string;
  title: string;
  channel?: string;
  /** Licencia libre (Creative Commons Atribución): se puede volver a publicar dando crédito al autor */
  license?: 'cc-by';
}

/**
 * Fondo de video con licencia verificada para el Reel (Wikimedia Commons
 * CC0/CC BY/PD de gobierno; Pexels/Pixabay solo con clave ya existente).
 * Es ilustración temática genérica: nunca se presenta como el hecho.
 */
export interface LicensedBackgroundFootage {
  provider: 'wikimedia' | 'pexels' | 'pixabay';
  id: string;
  title: string;
  /** URL directa del archivo de video */
  url: string;
  /** Página de la obra (prueba de licencia/autor) */
  pageUrl: string;
  author: string;
  license: string;
  licenseUrl?: string;
  width: number;
  height: number;
  durationSeconds?: number;
  mime?: string;
  /** Consulta visual que lo encontró */
  query: string;
  retrievedAt: string;
}

export interface VideoScript {
  hook: string;
  beats: string[];
  close: string;
}

export interface ChannelSelection {
  facebook: boolean;
  telegram: boolean;
  bluesky: boolean;
  linkedIn: boolean;
  instagram?: boolean;
  facebookReel?: boolean;
  mastodon?: boolean;
  threads?: boolean;
  youtube?: boolean;
  twitter?: boolean;
}

export interface ChannelResult {
  success: boolean;
  simulated?: boolean;
  skipped?: boolean; // Canal sin credenciales: no se intentó y no bloquea la publicación
  error?: string;
}

export interface QueuedPublication {
  id: string;
  news: ProcessedNews;
  channels: ChannelSelection;
  customCopies?: {
    facebook?: string;
    twitter?: string;
    telegram?: string;
    linkedIn?: string;
    bluesky?: string;
  };
  scheduledFor: string; // Fecha ISO calculada con anti-spam jitter (45 a 75 min)
  status: 'queued' | 'publishing' | 'published' | 'failed' | 'expired';
  healAttempts?: number; // Reintentos del Auditor tras agotar maxAttempts
  isBreaking?: boolean; // Publicada por el Protocolo de Urgencia Máxima
  igDeferred?: boolean; // El Reel de Instagram ya se reprogramó una vez a la franja de audiencia (18:00–21:00 Bogotá)
  attempts: number;
  maxAttempts: number;
  lastAttemptAt?: string;
  publishedAt?: string;
  error?: string;
  results?: {
    facebook?: ChannelResult & { postId?: string };
    telegram?: ChannelResult & { messageId?: string };
    twitter?: ChannelResult & { tweetId?: string };
    linkedIn?: ChannelResult & { postId?: string };
    bluesky?: ChannelResult & { uri?: string };
    instagram?: ChannelResult & { mediaId?: string };
    facebookReel?: ChannelResult & { videoId?: string; commentId?: string; commentError?: string };
    mastodon?: ChannelResult & { url?: string };
    threads?: ChannelResult & { postId?: string };
    youtube?: ChannelResult & { url?: string };
  };
  createdAt: string;
}

export interface NewsConfig {
  autoPilot: boolean;
  checkIntervalMinutes: number;
  brandName: string;
  badgeText: string;
  badgeColor: string;
  selectedCategories: NewsCategory[];
  facebookPageId?: string;
  facebookAccessToken?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  xApiKey?: string;
  xApiSecret?: string;
  xAccessToken?: string;
  xAccessSecret?: string;
  linkedInAccessToken?: string;
  linkedInOrganizationId?: string;
  blueskyHandle?: string;
  blueskyPassword?: string;
}
