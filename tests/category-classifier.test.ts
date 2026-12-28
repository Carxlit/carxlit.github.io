import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyCategory,
  validateCategory,
  categoryShadowMode,
  categoryDiffers,
  resolveCategory,
  paintedCategory,
} from '../src/lib/agents/category-classifier.ts';

const cases: [string, string, string][] = [
  // [titular, esperado, nota]
  ['Muere el velocista Clarence Munyai, atleta de los Enhanced Games', 'DEPORTE', 'caso reportado: era GEOPOLÍTICA'],
  ['Estados Unidos impone nuevas sanciones a Venezuela y bloquea su petróleo', 'GEOPOLÍTICA', '2 actores + sanción'],
  ['Rusia bombardea Ucrania y Kiev pide ayuda militar a la OTAN', 'GEOPOLÍTICA', 'guerra entre Estados'],
  ['Colombia y Venezuela reabren la frontera tras acuerdo diplomático', 'GEOPOLÍTICA', 'diplomacia/frontera'],
  ['Elecciones en Colombia: el Congreso debate la reforma del presidente', 'POLÍTICA', 'un país, poder interno'],
  ['Golpe de estado en Bolivia: el gobierno denuncia a los militares', 'POLÍTICA', 'interno, sin actor externo'],
  ['La inflación sube y el banco central mantiene la tasa de interés', 'ECONOMÍA', 'bolsillo'],
  ['El dólar y la bolsa caen por el precio del petróleo', 'ECONOMÍA', 'mercado, no geopolítica'],
  ['Estados Unidos anuncia aranceles a México y China responde con sanciones', 'GEOPOLÍTICA', 'arancel como arma entre Estados'],
  ['Dengue: los hospitales reportan más casos de los que admite la cifra oficial', 'SALUD', 'cifra oculta salud'],
  ['Huracán deja inundaciones y miles de evacuados en el Caribe', 'CLIMA', 'desastre'],
  ['Capturan a un cabecilla del cartel por narcotráfico y extorsión', 'SEGURIDAD', 'crimen'],
  ['Ciberataque con ransomware filtra datos de un hospital', 'SEGURIDAD', 'crimen digital (salud es víctima, no tema)'],
  ['OpenAI lanza un modelo de inteligencia artificial y Nvidia vende más chips', 'TECNOLOGÍA', 'IA/producto'],
  ['La selección gana el mundial de fútbol con un gol en el minuto 90', 'DEPORTE', 'mundial no es geopolítica'],
  ['Una escuela rural estrena biblioteca con donaciones de vecinos', 'SOCIEDAD', 'fallback seguro'],
  ['Fallece una cantante muy querida a los 80 años', 'SOCIEDAD', 'cultura/farándula va a Sociedad'],
  ['Intensa nevada en la Cachemira india deja muertos, desaparecidos y zonas sin electricidad', 'CLIMA', 'caso 2026-12-28: era GEOPOLÍTICA; Cachemira disputada no convierte nieve en geopolítica'],
  ['Familia muere en accidente vial tras liberación de su hijo', 'SOCIEDAD', 'caso 2026-12-28: era GEOPOLÍTICA; accidente es sociedad'],
  ['New York family killed in crash while driving son home from jail', 'SOCIEDAD', 'mismo caso, titular en inglés del feed'],
];

for (const [title, expected, note] of cases) {
  test(`${expected} — ${note}`, () => {
    const r = classifyCategory({ title, feedHint: 'GEOPOLÍTICA' }); // pista mala a propósito
    assert.equal(r.category, expected, `${title} -> ${r.category} (${r.reason})`);
  });
}

test('validateCategory rechaza GEOPOLÍTICA sin evidencia y degrada', () => {
  const r = validateCategory('GEOPOLÍTICA', { title: 'Muere el velocista Clarence Munyai, atleta de los Enhanced Games' });
  assert.equal(r.accepted, false);
  assert.equal(r.category, 'DEPORTE');
});

test('validateCategory acepta GEOPOLÍTICA con evidencia', () => {
  const r = validateCategory('GEOPOLÍTICA', { title: 'Estados Unidos impone sanciones a Irán por su programa de misiles' });
  assert.equal(r.accepted, true);
  assert.equal(r.category, 'GEOPOLÍTICA');
});

test('sin señal: SOCIEDAD, nunca GEOPOLÍTICA', () => {
  const r = classifyCategory({ title: 'Algo ocurrió esta mañana en la ciudad', feedHint: 'GEOPOLÍTICA' });
  assert.equal(r.category, 'SOCIEDAD');
  assert.equal(r.confidence, 'baja');
});

/* ---- Modo sombra: medir sin cambiar lo pintado ---- */

test('taxonomía encendida por defecto; sombra solo con CATEGORY_SHADOW_MODE=1', () => {
  assert.equal(categoryShadowMode({}), false);
  assert.equal(categoryShadowMode({ CATEGORY_SHADOW_MODE: '1' }), true);
  assert.equal(categoryShadowMode({ CATEGORY_SHADOW_MODE: '0' }), false);
  assert.equal(categoryShadowMode({ CATEGORY_SHADOW_MODE: 'off' }), false);
  assert.equal(categoryShadowMode({ CATEGORY_SHADOW_UNTIL: '2999-01-01T00:00:00Z' }), true);
  assert.equal(categoryShadowMode({ CATEGORY_SHADOW_UNTIL: '2000-01-01T00:00:00Z' }), false);
});

test('en sombra se pinta la vieja y la nueva queda medida (Munyai)', () => {
  const r = resolveCategory({
    stage: 'test',
    legacyCategory: 'GEOPOLÍTICA',
    title: 'Muere el velocista Clarence Munyai, atleta de los Enhanced Games',
    feedHint: 'GEOPOLÍTICA',
    shadow: true,
  });
  assert.equal(r.category, 'GEOPOLÍTICA'); // lo pintado no cambia en sombra
  assert.equal(r.shadowCategory, 'DEPORTE');
  assert.equal(r.differs, true);
});

test('encendido (sombra apagada) se pinta la nueva validada', () => {
  const r = resolveCategory({
    stage: 'test',
    legacyCategory: 'GEOPOLÍTICA',
    proposed: 'GEOPOLÍTICA',
    title: 'Muere el velocista Clarence Munyai, atleta de los Enhanced Games',
    shadow: false,
  });
  assert.equal(r.category, 'DEPORTE'); // compuerta: sin evidencia no hay geopolítica
  assert.equal(r.accepted, false);
});

test('ECONOMÍA GLOBAL vs ECONOMÍA no cuenta como diferencia', () => {
  assert.equal(categoryDiffers('ECONOMÍA GLOBAL', 'ECONOMÍA'), false);
  assert.equal(categoryDiffers('PODER & SOCIEDAD', 'SALUD'), true);
  assert.equal(categoryDiffers('GEOPOLÍTICA', 'GEOPOLÍTICA'), false);
});

test('paintedCategory: sombra pinta la cruda, encendido valida', () => {
  const news = {
    id: 'test-munyai',
    category: 'GEOPOLÍTICA',
    originalTitle: 'Muere el velocista Clarence Munyai, atleta de los Enhanced Games',
    headline: 'MUERE EL VELOCISTA CLARENCE MUNYAI',
    subHeadline: '',
  };
  assert.equal(paintedCategory(news, true), 'GEOPOLÍTICA');
  assert.equal(paintedCategory(news, false), 'DEPORTE');
});
