import { describe, it, expect } from '@jest/globals';
import '../tests/setup.js';
import { applyWatchedMarks } from '../src/routes/catalog.js';

describe('catálogos: marcas de visto', () => {
  const metas = [
    { id: 'tt0111161', name: 'Cadena perpetua' },
    { id: 'tt0133093', name: 'Matrix' },
    { id: 'tt9999999', name: 'Otra' }
  ];

  it('marca solo lo visto en Trakt', () => {
    const result = applyWatchedMarks(metas, new Set(['tt0111161', 'tt0133093']));
    expect(result[0].name).toBe('✔️ Cadena perpetua');
    expect(result[1].name).toBe('✔️ Matrix');
    expect(result[2].name).toBe('Otra');
  });

  it('no duplica el ✔️ si ya estaba marcado', () => {
    const result = applyWatchedMarks([{ id: 'tt0111161', name: '✔️ Cadena perpetua' }], new Set(['tt0111161']));
    expect(result[0].name).toBe('✔️ Cadena perpetua');
  });

  it('devuelve los metas intactos sin datos de vistos', () => {
    expect(applyWatchedMarks(metas, null)).toBe(metas);
    expect(applyWatchedMarks(metas, new Set())).toBe(metas);
  });

  it('no muta la lista original', () => {
    applyWatchedMarks(metas, new Set(['tt0133093']));
    expect(metas[1].name).toBe('Matrix');
  });
});
