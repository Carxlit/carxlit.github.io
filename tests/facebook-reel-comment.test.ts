import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFacebookReelDescription,
  buildFacebookReelFirstComment,
} from '../src/lib/news/facebook-reel-text.ts';

const url = 'https://puntociegoglobal.pages.dev/noticias/ejemplo/';

test('Reel FB: la descripción no lleva la URL, apunta al primer comentario', () => {
  const desc = buildFacebookReelDescription({
    headline: 'Titular',
    subHeadline: 'Resumen',
    articleUrl: url,
  } as any);
  assert.ok(!desc.includes(url));
  assert.ok(desc.includes('primer comentario'));
});

test('Reel FB: el primer comentario lleva el enlace de nuestra página', () => {
  assert.equal(buildFacebookReelFirstComment(url), `📖 Análisis completo y fuentes: ${url}`);
});

test('Reel FB sin artículo en línea: sin aviso de comentario', () => {
  const desc = buildFacebookReelDescription({ headline: 'Titular' } as any);
  assert.ok(!desc.includes('primer comentario'));
});
