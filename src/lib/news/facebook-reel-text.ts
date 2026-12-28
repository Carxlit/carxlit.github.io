/**
 * Texto del Reel de Facebook (decisión del dueño 2026-12-27): solo video/Reel como en
 * Instagram, nada de posts; el enlace a la noticia de nuestra página NO va en la
 * descripción, va en el primer comentario del Reel.
 */
export function buildFacebookReelDescription(
  news: { blueskyPost?: string; subHeadline?: string; headline: string; articleUrl?: string },
  credits: string[] = []
): string {
  const body = (news.blueskyPost || news.subHeadline || news.headline).trim();
  return [
    body,
    news.articleUrl ? '📖 Análisis completo y fuentes en el primer comentario 👇' : '',
    ...credits,
  ].filter(Boolean).join('\n\n');
}

/** Primer comentario del Reel de Facebook: enlace a la noticia en puntociegoglobal.pages.dev */
export function buildFacebookReelFirstComment(articleUrl: string): string {
  return `📖 Análisis completo y fuentes: ${articleUrl}`;
}
