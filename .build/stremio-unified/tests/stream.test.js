import { mergeStreams, MAX_STREAMS } from '../src/routes/stream.js';

describe('mergeStreams', () => {
  const make = (prefix, n) => Array.from({ length: n }, (_, i) => ({
    name: prefix,
    infoHash: `${prefix}-${i}`,
    title: `${prefix} ${i}`
  }));

  it('recorta la lista a MAX_STREAMS', () => {
    const result = mergeStreams([make('a', 500), make('b', 500)]);
    expect(result.length).toBe(MAX_STREAMS);
  });

  it('no deja fuera a un backend entero (round-robin)', () => {
    const result = mergeStreams([make('a', 100), make('b', 100)]);
    const fromA = result.filter(s => s.name === 'a').length;
    const fromB = result.filter(s => s.name === 'b').length;
    expect(fromA).toBeGreaterThan(0);
    expect(fromB).toBeGreaterThan(0);
  });

  it('deduplica por infoHash/url', () => {
    const dup = { infoHash: 'same', title: 'x' };
    const result = mergeStreams([[dup], [{ ...dup }]]);
    expect(result.length).toBe(1);
  });

  it('mantiene el orden de calidad de cada backend', () => {
    const result = mergeStreams([make('a', 3)], 3);
    expect(result.map(s => s.infoHash)).toEqual(['a-0', 'a-1', 'a-2']);
  });
});
