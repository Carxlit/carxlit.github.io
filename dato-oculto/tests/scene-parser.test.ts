import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { IDENTITY } from '../src/config/identity.js';
import { evaluateDatoOcultoGate, type DatoOcultoQueueItem } from '../src/integration/queue-adapter.js';
import { parseReelScript } from '../src/parser/scene-parser.js';

describe('parseReelScript', () => {
  it('parsea correctamente el ejemplo completo Cleopatra/iPhone', () => {
    const raw = JSON.parse(
      fs.readFileSync(path.resolve('examples/cleopatra-iphone.json'), 'utf8')
    );
    const parsed = parseReelScript(raw);

    expect(parsed.id).toBe('cleopatra-iphone-2491-vs-2075');
    expect(parsed.cifraHeroe).toBe('2.491 vs 2.075 AÑOS');
    expect(parsed.cierreIncluido).toBe(true);
    expect(parsed.escenas.length).toBe(12);

    // Verifica normalización hablada sin tocar años
    const escenaPiramide = parsed.escenas.find((e) => e.textoOriginal.includes('2560 a. C.'));
    expect(escenaPiramide?.textoHablado).toContain('2560 a. C.');

    const escenaGiro = parsed.escenas.find((e) => e.textoOriginal.includes('2.491'));
    expect(escenaGiro?.textoHablado).toContain('2 mil 491');

    const escenaIphone = parsed.escenas.find((e) => e.textoOriginal.includes('2.075'));
    expect(escenaIphone?.textoHablado).toContain('2007');
    expect(escenaIphone?.textoHablado).toContain('2 mil 75');
  });

  it('añade automáticamente el cierre fijo de @datooculto.global si falta en el JSON', () => {
    const parsed = parseReelScript({
      id: 'dato-prueba',
      titulo: 'Prueba de cierre automático',
      cifraHeroe: '28.000',
      fuente: {
        nombre: 'USGS',
        anio: 2026,
        url: 'https://earthquake.usgs.gov/',
      },
      escenas: [
        { texto: 'Escena uno con 28.000 datos.', emocion: 'sorpresa', gesto: 'senalar', prop: 'globo', fondo: 'oceano' },
        { texto: 'Escena dos.', emocion: 'duda', gesto: 'encogerse', prop: 'reloj', fondo: 'historia' },
        { texto: 'Escena tres.', emocion: 'asombro', gesto: 'contar', prop: 'grafico_barras', fondo: 'laboratorio' },
        { texto: 'Escena cuatro.', emocion: 'serio', gesto: 'linterna', prop: 'animal', fondo: 'naturaleza' },
        { texto: 'Escena cinco ¿sí o no?', emocion: 'risa', gesto: 'neutral', prop: 'cerebro', fondo: 'abstracto' },
      ],
    });

    expect(parsed.escenas.length).toBe(6);
    expect(parsed.escenas[5].textoOriginal).toBe(IDENTITY.closingLine);
    expect(parsed.escenas[0].textoHablado).toContain('28 mil');
  });

  it('rechaza guiones inválidos (sin cifraHeroe, sin URL válida o con prop desconocido)', () => {
    expect(() =>
      parseReelScript({
        id: 'mal-guion',
        titulo: 'Sin cifra',
        cifraHeroe: '',
        fuente: { nombre: 'X', anio: 2026, url: 'no-es-url' },
        escenas: [],
      })
    ).toThrow();
  });

  it('exige aprobación de Carlos antes de publicar y respeta franja 18:00-21:00 Bogotá', () => {
    const baseItem: DatoOcultoQueueItem = {
      id: 'do-1',
      scriptId: 'cleopatra-iphone-2491-vs-2075',
      titulo: 'Cleopatra vs iPhone',
      cifraHeroe: '2.491 vs 2.075 AÑOS',
      fuenteNombre: 'Wikipedia ES',
      fuenteUrl: 'https://es.wikipedia.org/wiki/Cleopatra',
      videoPath: 'output/reel.mp4',
      coverPath: 'output/cover.jpg',
      captionPath: 'output/caption.txt',
      captionText: 'Caption',
      targetHandle: IDENTITY.handle,
      approvalStatus: 'pending_carlos',
      status: 'queued',
      createdAt: new Date().toISOString(),
    };

    // Sin aprobación de Carlos -> bloqueado en cola
    const inWindowDate = new Date('2026-12-26T23:30:00Z'); // 18:30 Bogotá
    expect(evaluateDatoOcultoGate(baseItem, [baseItem], inWindowDate).action).toBe('wait_approval');

    // Aprobado pero fuera de franja (15:00 Bogotá = 20:00 UTC) -> defer_window
    const approved = { ...baseItem, approvalStatus: 'approved' as const };
    const outWindowDate = new Date('2026-12-26T20:00:00Z');
    expect(evaluateDatoOcultoGate(approved, [approved], outWindowDate).action).toBe('defer_window');

    // Aprobado y dentro de franja (18:30 Bogotá) -> publish
    expect(evaluateDatoOcultoGate(approved, [approved], inWindowDate).action).toBe('publish');
  });
});
