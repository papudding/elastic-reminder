import { vi } from 'vitest';

/** 测试统一停在工作日上午，避开 17:00 后窗口收窄和宿主时区差异。 */
export const TEST_NOW = new Date('2026-12-17T10:30:00+08:00');
export const TEST_DATE = '2026-12-17';

/** 只冻结 Date，不冻结定时器；避免影响 fetch、SQLite 和测试框架自己的超时。 */
export function useFixedDate(): void {
  vi.useFakeTimers({ now: TEST_NOW, toFake: ['Date'] });
}

export function useRealDate(): void {
  vi.useRealTimers();
}
