import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSpamComment,
  normalizeRegistry,
  perPostCapFromEnv,
  pruneRegistry,
  recordReply,
  scoreComment,
  selectCandidates,
  shadowModeFromEnv,
  type PendingLike,
} from '../src/lib/agents/comment-replies-policy.ts';

let seq = 0;
const mk = (text: string, extra: Partial<PendingLike> = {}): PendingLike => {
  seq++;
  return {
    key: `ig:c${seq}`,
    network: 'instagram',
    commentId: `c${seq}`,
    postId: 'reel1',
    postKey: 'ig:reel1',
    text,
    author: `user${seq}`,
    post: 'Cifra oculta',
    timestamp: seq,
    ...extra,
  };
};

test('tope 15 por Reel: con 14 ya respondidas solo entra 1 candidato de ese Reel', () => {
  const pending = Array.from({ length: 30 }, (_, i) => mk(`¿Pregunta número ${i} sobre la cifra?`));
  const { selected, deferred } = selectCandidates(pending, { 'ig:reel1': 14 }, { maxCandidates: 50 });
  assert.equal(selected.length, 1);
  assert.equal(deferred, 29);
});

test('tope 15 por Reel: Reel lleno no bloquea otro Reel', () => {
  const pending = [
    ...Array.from({ length: 5 }, (_, i) => mk(`¿Pregunta A${i}?`)),
    ...Array.from({ length: 5 }, (_, i) =>
      mk(`¿Pregunta B${i}?`, { postId: 'reel2', postKey: 'ig:reel2' })
    ),
  ];
  const { selected } = selectCandidates(pending, { 'ig:reel1': 15 }, { maxCandidates: 50 });
  assert.equal(selected.length, 5);
  assert.ok(selected.every((c) => c.postKey === 'ig:reel2'));
});

test('sin historial: máximo 15 candidatos de un mismo Reel aunque haya 174 comentarios', () => {
  const pending = Array.from({ length: 174 }, (_, i) => mk(`Comentario válido número ${i} sobre la noticia`));
  const { selected } = selectCandidates(pending, {}, { maxCandidates: 100 });
  assert.equal(selected.length, 15);
});

test('prioridad: preguntas y debate antes que saludos', () => {
  const pending = [
    mk('Gracias por la información'),
    mk('¿Cuál es la fuente de esa cifra? No creo que sea verdad'),
    mk('Muy buen video'),
    mk('¿Por qué el gobierno no publica los datos completos?'),
  ];
  const { selected } = selectCandidates(pending, {}, { maxCandidates: 2 });
  assert.ok(selected[0].text.includes('fuente'));
  assert.ok(selected[1].text.includes('Por qué'));
  assert.ok(scoreComment({ text: '¿Y la fuente?' }) > scoreComment({ text: 'gracias' }));
});

test('spam no se responde ni consume cupo', () => {
  const pending = [
    mk('Gana dinero fácil, escríbeme al WhatsApp https://ejemplo.com'),
    mk('@amigo @otro 😀😀😀'),
    mk('Sígueme y te sigo, follow back'),
    mk('¿Dónde puedo leer el análisis completo?'),
  ];
  const { selected, skipped } = selectCandidates(pending, { 'ig:reel1': 14 }, { maxCandidates: 10 });
  assert.equal(skipped.length, 3);
  assert.equal(selected.length, 1);
  assert.ok(isSpamComment('compra ahora en el link de mi perfil'));
  assert.ok(!isSpamComment('No estoy de acuerdo, faltan fuentes'));
});

test('anti-duplicado: mismo autor o mismo texto en el Reel solo una vez', () => {
  const pending = [
    mk('¿Cuál es la fuente?', { author: 'ana' }),
    mk('¿Y los datos completos dónde están?', { author: 'ana' }),
    mk('¿Cuál es la fuente?', { author: 'luis' }),
    mk('¿Cuál es la fuente?', { author: 'luis', postId: 'reel2', postKey: 'ig:reel2' }),
  ];
  const { selected, skipped } = selectCandidates(pending, {}, { maxCandidates: 10 });
  assert.equal(selected.length, 2); // ana en reel1 + luis en reel2
  assert.equal(skipped.length, 2);
});

test('registro: lee formato viejo, cuenta por Reel y poda', () => {
  const reg = normalizeRegistry({ ids: ['ig:a', 'ig:a', 'ig:b'] });
  assert.deepEqual(reg.ids, ['ig:a', 'ig:b']);
  assert.deepEqual(reg.byPost, {});
  const c = mk('¿Pregunta?');
  recordReply(reg, c, 1_000);
  recordReply(reg, { ...c, key: 'ig:otra' }, 2_000);
  assert.equal(reg.byPost['ig:reel1'].sent, 2);
  const pruned = pruneRegistry(reg, 2_000 + 31 * 86_400_000);
  assert.deepEqual(pruned.byPost, {});
  assert.ok(pruned.ids.includes('ig:a'));
});

test('env: tope 1–15 y sombra', () => {
  assert.equal(perPostCapFromEnv(undefined), 15);
  assert.equal(perPostCapFromEnv('10'), 10);
  assert.equal(perPostCapFromEnv('99'), 15);
  assert.equal(perPostCapFromEnv('0'), 15);
  assert.ok(shadowModeFromEnv('true'));
  assert.ok(!shadowModeFromEnv(undefined));
});
