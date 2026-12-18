import { describe, expect, it } from 'vitest';
import { drawPhase } from '../src/app/drawPhase';

describe('抽取阶段', () => {
  it('前 0.8 秒在筛候选', () => {
    expect(drawPhase(0)).toBe('candidates');
    expect(drawPhase(799)).toBe('candidates');
  });

  it('0.8–2.5 秒在排布', () => {
    expect(drawPhase(800)).toBe('arrange');
    expect(drawPhase(2499)).toBe('arrange');
  });

  it('超过 2.5 秒进入建议', () => {
    expect(drawPhase(2500)).toBe('suggest');
    expect(drawPhase(9000)).toBe('suggest');
  });
});
