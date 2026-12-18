import { describe, expect, it } from 'vitest';
import { barHeight } from '../src/app/barGeometry';

describe('柱高', () => {
  it('最大值顶满', () => {
    expect(barHeight(5, 5)).toBe(96);
  });

  it('0 值也有一根可点的底线', () => {
    expect(barHeight(0, 5)).toBe(6);
  });

  it('线性插值', () => {
    expect(barHeight(3, 5)).toBe(60);
  });

  it('max 为 0 时不炸', () => {
    expect(barHeight(0, 0)).toBe(6);
  });

  it('超过 max 被夹住', () => {
    expect(barHeight(9, 5)).toBe(96);
  });
});
