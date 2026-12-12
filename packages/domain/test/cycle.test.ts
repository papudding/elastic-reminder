import { describe, expect, it } from 'vitest';
import { DomainError } from '../src/errors.js';
import type { DayContext } from '../src/model/index.js';
import { defaultDayContext, defaultDayType, isRoutineActive, weekdayOf } from '../src/rules/cycle.js';

function contextWithOverride(date: string, cycleOverride: DayContext['cycleOverride']): DayContext {
  return { ...defaultDayContext(date), cycleOverride };
}

describe('weekdayOf', () => {
  it('按 UTC 判定周几', () => {
    expect(weekdayOf('2026-12-11')).toBe(5);
    expect(weekdayOf('2026-12-12')).toBe(6);
    expect(weekdayOf('2026-12-13')).toBe(0);
  });

  it('日期格式不对时抛错', () => {
    expect(() => weekdayOf('2026/12/11')).toThrow(DomainError);
  });
});

describe('defaultDayType', () => {
  it('周六周日算周末，其余算上班日', () => {
    expect(defaultDayType('2026-12-11')).toBe('workday');
    expect(defaultDayType('2026-12-12')).toBe('weekend');
    expect(defaultDayType('2026-12-13')).toBe('weekend');
  });
});

describe('isRoutineActive', () => {
  it('每天的固定项始终生效', () => {
    expect(isRoutineActive('daily', '2026-12-11', null)).toBe(true);
    expect(isRoutineActive('daily', '2026-12-12', null)).toBe(true);
  });

  it('工作日周期只在周一至周五生效', () => {
    expect(isRoutineActive('weekday', '2026-12-11', null)).toBe(true);
    expect(isRoutineActive('weekday', '2026-12-12', null)).toBe(false);
  });

  it('周末周期只在周六周日生效', () => {
    expect(isRoutineActive('weekend', '2026-12-11', null)).toBe(false);
    expect(isRoutineActive('weekend', '2026-12-12', null)).toBe(true);
  });

  it('调休上班的周六按工作日投放', () => {
    const context = contextWithOverride('2026-12-12', 'weekday');
    expect(isRoutineActive('weekday', '2026-12-12', context)).toBe(true);
    expect(isRoutineActive('weekend', '2026-12-12', context)).toBe(false);
  });

  it('调休放假的周三按周末投放', () => {
    const context = contextWithOverride('2026-12-09', 'weekend');
    expect(isRoutineActive('weekend', '2026-12-09', context)).toBe(true);
    expect(isRoutineActive('weekday', '2026-12-09', context)).toBe(false);
  });

  it('当天周期设为每天时全部生效', () => {
    const context = contextWithOverride('2026-12-12', 'daily');
    expect(isRoutineActive('weekend', '2026-12-12', context)).toBe(true);
    expect(isRoutineActive('weekday', '2026-12-12', context)).toBe(true);
  });

  it('每周三只在周三生效（FR-75）', () => {
    expect(isRoutineActive('weekly', '2026-12-16', null, 3)).toBe(true);
    expect(isRoutineActive('weekly', '2026-12-17', null, 3)).toBe(false);
    expect(isRoutineActive('weekly', '2026-12-11', null, 3)).toBe(false);
  });

  it('每周周期不受当天调休覆盖影响（FR-75）', () => {
    const context = contextWithOverride('2026-12-16', 'weekend');
    expect(isRoutineActive('weekly', '2026-12-16', context, 3)).toBe(true);
    expect(isRoutineActive('weekly', '2026-12-17', context, 3)).toBe(false);
  });

  it('每周周期没写周几时永不投放（FR-75）', () => {
    expect(isRoutineActive('weekly', '2026-12-16', null, null)).toBe(false);
  });
});
