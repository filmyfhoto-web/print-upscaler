import { describe, expect, it } from 'vitest';
import { applyVectorMode, colorsToInk, inkToColors, VECTOR_INK_OPTIONS, VECTOR_MODES, vectorModeOf } from '../src';

describe('vectorize options', () => {
  it('ink count adds one background colour, auto stays 0, capped at 16', () => {
    expect(inkToColors(0)).toBe(0);
    expect(inkToColors(1)).toBe(2);
    expect(inkToColors(8)).toBe(9);
    expect(inkToColors(40)).toBe(16);
    for (const ink of VECTOR_INK_OPTIONS) expect(colorsToInk(inkToColors(ink))).toBe(ink);
    expect(colorsToInk(0)).toBe(0);
  });
  it('modes round-trip and custom settings match no mode', () => {
    for (const m of VECTOR_MODES) expect(vectorModeOf(applyVectorMode(m.id))).toBe(m.id);
    expect(applyVectorMode('bw')).toEqual({ colors: 2, detail: 'high' });
    expect(vectorModeOf({ colors: 4, detail: 'low' })).toBeNull();
  });
});
