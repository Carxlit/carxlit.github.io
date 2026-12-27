import {
  EDITORIAL_CATEGORIES,
  categoryShadowMode,
  mappedCategory,
} from '../agents/category-classifier';
import type { NewsCategory } from '../../types/news';

/** Secciones del menú de siempre (modo sombra: el sitio no cambia). */
export const LEGACY_SITE_CATEGORIES: NewsCategory[] = [
  'GEOPOLÍTICA',
  'ECONOMÍA GLOBAL',
  'TECNOLOGÍA & IA',
  'SEGURIDAD & DEFENSA',
  'PODER & SOCIEDAD',
];

/**
 * Secciones fijas del menú: las 5 de siempre mientras dure la sombra y las
 * 9 nuevas al encender (CATEGORY_SHADOW_MODE=0). Se evalúa al importar:
 * reiniciar el proceso/reconstruir el sitio tras cambiar la variable.
 * Las URLs viejas (categoria/economia-global/…) no se tocan: lo publicado
 * no se re-etiqueta; para agrupar, usar siteCategoryFor().
 */
export const SITE_CATEGORIES: NewsCategory[] = categoryShadowMode()
  ? LEGACY_SITE_CATEGORIES
  : [...EDITORIAL_CATEGORIES];

/** Sección donde se agrupa una noticia: mapeada a la nueva solo al encender. */
export function siteCategoryFor(category: string | undefined): NewsCategory {
  return categoryShadowMode() ? ((category || 'PODER & SOCIEDAD') as NewsCategory) : mappedCategory(category);
}

export function categorySlug(category: string): string {
  return (
    String(category || 'general')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' y ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'general'
  );
}

export function categoryPath(category: string): string {
  return `categoria/${categorySlug(category)}/`;
}

const WORD_START = new RegExp('(^|\\s)(\\p{L})', 'gu');

/** Título de sección legible: "TECNOLOGÍA & IA" -> "Tecnología & IA" */
export function categoryLabel(category: string): string {
  return String(category || 'General')
    .toLowerCase()
    .replace(WORD_START, (_m, sp: string, ch: string) => sp + ch.toUpperCase())
    .replace(/\bIa\b/g, 'IA');
}
