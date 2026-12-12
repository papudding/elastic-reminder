import { describe, expect, it } from 'vitest';
import { pickReminderNode } from '../src/rules/index.js';

const ALL = ['09:00', '14:00', '17:00', '22:00'];

describe('pickReminderNode', () => {
  it('到点当刻就推', () => {
    expect(pickReminderNode('14:00', ALL, ['09:00'])).toEqual({ push: '14:00', markPushed: ALL.filter((n) => n <= '14:00') });
  });

  it('晚 90 分钟以内补推最近一个节点', () => {
    expect(pickReminderNode('15:20', ALL, ['09:00'])).toEqual({
      push: '14:00',
      markPushed: ['09:00', '14:00'],
    });
  });

  it('晚超过 90 分钟只记已过、不推送', () => {
    expect(pickReminderNode('16:00', ALL, ['09:00'])).toEqual({
      push: null,
      markPushed: ['09:00', '14:00'],
    });
  });

  it('收官节点过期同样不补推', () => {
    expect(pickReminderNode('23:40', ALL, ['09:00', '14:00', '17:00'])).toEqual({
      push: null,
      markPushed: ALL,
    });
  });

  it('全推过就什么都不做', () => {
    expect(pickReminderNode('22:30', ALL, ALL)).toEqual({ push: null, markPushed: [] });
  });

  it('没启用任何节点时不动作', () => {
    expect(pickReminderNode('10:00', [], [])).toEqual({ push: null, markPushed: [] });
  });
});
