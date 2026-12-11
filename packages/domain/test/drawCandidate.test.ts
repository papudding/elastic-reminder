import { describe, expect, it } from 'vitest';
import { collectCandidates } from '../src/rules/drawCandidate.js';
import { makeTask } from './helpers.js';

describe('collectCandidates', () => {
  it('按主任务抽取时只取在库的顶层弹性任务', () => {
    const tasks = [
      makeTask({ id: 'a' }),
      makeTask({ id: 'b', status: 'today' }),
      makeTask({ id: 'c', status: 'archived' }),
      makeTask({ id: 'd', status: 'frozen' }),
      makeTask({ id: 'e', kind: 'routine', cycle: 'daily' }),
      makeTask({ id: 'f', parentId: 'a' }),
    ];
    const candidates = collectCandidates(tasks, 'parent');
    expect(candidates.map((candidate) => candidate.task.id)).toEqual(['a']);
    expect(candidates[0]?.parent).toBeNull();
    expect(candidates[0]?.stepIndex).toBeNull();
  });

  it('按子任务抽取时带上所属主任务与步骤序号', () => {
    const tasks = [
      makeTask({ id: 'parent' }),
      makeTask({ id: 's1', parentId: 'parent', order: 0 }),
      makeTask({ id: 's2', parentId: 'parent', order: 1, status: 'done' }),
    ];
    const candidates = collectCandidates(tasks, 'subtask');
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.task.id).toBe('s1');
    expect(candidates[0]?.parent?.id).toBe('parent');
    expect(candidates[0]?.stepIndex).toBe(1);
  });

  it('主任务已归档或冷冻时，其子任务不参与抽取', () => {
    const tasks = [
      makeTask({ id: 'parent', status: 'archived' }),
      makeTask({ id: 's1', parentId: 'parent' }),
    ];
    expect(collectCandidates(tasks, 'subtask')).toEqual([]);
  });
});
