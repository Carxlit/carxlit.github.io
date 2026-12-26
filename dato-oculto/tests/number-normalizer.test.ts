import { describe, expect, it } from 'vitest';
import { normalizeNumbersForSpeech } from '../src/normalizer/number-normalizer.js';

describe('normalizeNumbersForSpeech', () => {
  it('convierte miles redondos con punto a formato hablado ("28.000" -> "28 mil")', () => {
    expect(normalizeNumbersForSpeech('Hay 28.000 especies registradas.')).toBe(
      'Hay 28 mil especies registradas.'
    );
    expect(normalizeNumbersForSpeech('Recorre 120.000 kilómetros.')).toBe(
      'Recorre 120 mil kilómetros.'
    );
  });

  it('convierte cifras con punto no redondas como 2.491 y 2.075', () => {
    expect(
      normalizeNumbersForSpeech('Pasaron 2.491 años frente a 2.075 años.')
    ).toBe('Pasaron 2 mil 491 años frente a 2 mil 75 años.');
  });

  it('convierte millones exactos y medios millones', () => {
    expect(normalizeNumbersForSpeech('Más de 2.000.000 de personas.')).toBe(
      'Más de 2 millones de personas.'
    );
    expect(normalizeNumbersForSpeech('Alcanzó 1.500.000 usuarios.')).toBe(
      'Alcanzó 1,5 millones usuarios.'
    );
  });

  it('NUNCA toca años (en 2007, 2560 a. C., año 1969, entre 1990 y 2020)', () => {
    expect(normalizeNumbersForSpeech('El primer iPhone salió en 2007.')).toBe(
      'El primer iPhone salió en 2007.'
    );
    expect(normalizeNumbersForSpeech('Se construyó en el año 2560 a. C.')).toBe(
      'Se construyó en el año 2560 a. C.'
    );
    expect(normalizeNumbersForSpeech('Entre 1990 y 2020 cambió todo.')).toBe(
      'Entre 1990 y 2020 cambió todo.'
    );
    expect(normalizeNumbersForSpeech('Desde 1969 hasta 2024.')).toBe(
      'Desde 1969 hasta 2024.'
    );
  });

  it('NUNCA toca porcentajes', () => {
    expect(normalizeNumbersForSpeech('Solo el 85% lo sabe y un 12,5% duda.')).toBe(
      'Solo el 85% lo sabe y un 12,5% duda.'
    );
    expect(normalizeNumbersForSpeech('Creció 1.200% en una década.')).toBe(
      'Creció 1.200% en una década.'
    );
  });

  it('maneja números grandes sin punto (5+ dígitos)', () => {
    expect(normalizeNumbersForSpeech('Produce 28000 vatios.')).toBe(
      'Produce 28 mil vatios.'
    );
  });
});
