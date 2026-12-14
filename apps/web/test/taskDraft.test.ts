import { describe, expect, it } from 'vitest';
import type { Task } from '@elastic-reminder/domain';
import {
  draftToCreateTaskInput,
  draftToUpdateTaskInput,
  taskToDraft,
  type TaskDraft,
} from '../src/app/taskDraft';

function makeDraft(overrides: Partial<TaskDraft> = {}): TaskDraft {
  return {
    title: '写周报',
    tags: ['work'],
    weight: 'medium',
    note: '',
    url: '',
    dueDate: '',
    dueTime: '',
    estimate: '',
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'a',
    parentId: null,
    title: '任务',
    note: '',
    kind: 'flexible',
    tags: [],
    weight: 'medium',
    progress: 0,
    status: 'pool',
    cycle: null,
    cycleWeekday: null,
    estimatedMinutes: null,
    fixedTime: null,
    order: 0,
    lastTouchedAt: '2026-12-11T00:00:00.000Z',
    lastRejectedAt: null,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

describe('draftToCreateTaskInput', () => {
  it('只填标题时，可选字段落成 null，标题去首尾空格', () => {
    expect(draftToCreateTaskInput(makeDraft({ title: '  写周报  ' }))).toEqual({
      title: '写周报',
      kind: 'flexible',
      tags: ['work'],
      weight: 'medium',
      note: '',
      url: null,
      estimatedMinutes: null,
      dueDate: null,
      dueTime: null,
    });
  });

  it('填全字段时，预估转数字、链接与约期按原样带上', () => {
    const input = draftToCreateTaskInput(
      makeDraft({
        title: '上线',
        note: ' 记得灰度 ',
        url: ' https://example.com/x ',
        dueDate: '2026-12-20',
        dueTime: '09:30',
        estimate: '45',
      }),
    );

    expect(input).toMatchObject({
      title: '上线',
      note: '记得灰度',
      url: 'https://example.com/x',
      estimatedMinutes: 45,
      dueDate: '2026-12-20',
      dueTime: '09:30',
    });
  });

  it('没选截止日时丢掉时间', () => {
    const input = draftToCreateTaskInput(makeDraft({ dueTime: '09:30' }));
    expect(input.dueDate).toBeNull();
    expect(input.dueTime).toBeNull();
  });
});

describe('draftToUpdateTaskInput', () => {
  it('编辑表单用同一套空值规则', () => {
    const input = draftToUpdateTaskInput(
      makeDraft({
        title: ' 改标题 ',
        note: ' 备注 ',
        estimate: '20',
        dueDate: '2026-12-21',
        dueTime: '',
      }),
    );

    expect(input).toMatchObject({
      title: '改标题',
      note: '备注',
      estimatedMinutes: 20,
      url: null,
      dueDate: '2026-12-21',
      dueTime: null,
    });
  });
});

describe('taskToDraft', () => {
  it('从任务回填：null 变空串，分钟变字符串', () => {
    expect(taskToDraft(makeTask())).toEqual({
      title: '任务',
      tags: [],
      weight: 'medium',
      note: '',
      url: '',
      dueDate: '',
      dueTime: '',
      estimate: '',
    });
  });

  it('有备注、链接、约期与预估时原样回填', () => {
    const task = makeTask({
      title: '上线',
      tags: ['work'],
      weight: 'heavy',
      note: '灰度',
      url: 'https://example.com/x',
      dueDate: '2026-12-20',
      dueTime: '09:30',
      estimatedMinutes: 30,
    });

    expect(taskToDraft(task)).toEqual({
      title: '上线',
      tags: ['work'],
      weight: 'heavy',
      note: '灰度',
      url: 'https://example.com/x',
      dueDate: '2026-12-20',
      dueTime: '09:30',
      estimate: '30',
    });
  });
});
