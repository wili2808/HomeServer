import { mergeStreams, streamKey, MAX_STREAMS } from '../src/routes/stream.js';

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

  it('deduplica season packs por infoHash:fileIdx, no sólo por infoHash', () => {
    const episode1 = { infoHash: 'pack', fileIdx: 1, title: 'S01E01' };
    const episode2 = { infoHash: 'pack', fileIdx: 2, title: 'S01E02' };
    const result = mergeStreams([[episode1], [episode2]]);
    expect(result).toHaveLength(2);
  });

  it('sigue deduplicando el mismo archivo del mismo torrent', () => {
    const a = { infoHash: 'pack', fileIdx: 3, title: 'S01E03' };
    const b = { infoHash: 'pack', fileIdx: 3, title: 'S01E03 (dup)' };
    const result = mergeStreams([[a], [b]]);
    expect(result).toHaveLength(1);
  });

  it('streamKey usa la URL si no hay infoHash', () => {
    expect(streamKey({ url: 'https://example.com/a.mkv' })).toBe('https://example.com/a.mkv');
    expect(streamKey({ infoHash: 'ABC', fileIdx: 0 })).toBe('abc:0');
  });
});
