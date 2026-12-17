import { describe, expect, it } from 'vitest';
import { ConflictError } from '../src/index.js';
import { FakeAdvisor } from './fakes.js';
import { createHarness, type Harness } from './harness.js';

async function seedFlexible(harness: Harness, specs: { title: string; weight: 'light' | 'medium' | 'heavy' }[]) {
  for (const spec of specs) {
    await harness.taskPool.createTask({ title: spec.title, kind: 'flexible', weight: spec.weight });
  }
}

describe('draw', () => {
  it('按设置下限抽取，且至少含一条轻量任务', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [
      { title: '写报告', weight: 'heavy' },
      { title: '整理房间', weight: 'heavy' },
      { title: '拉伸两分钟', weight: 'light' },
    ]);

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(2);
    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.some((task) => task?.weight === 'light')).toBe(true);
  });

  it('抽中的任务进入今日状态', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [{ title: '看书', weight: 'light' }]);

    const result = await harness.draw.draw('2026-12-11');

    const task = await harness.tasks.get(result.entries[0]?.taskId ?? '');
    expect(task?.status).toBe('today');
  });

  it('已在今日列表的任务不会重复抽', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [{ title: '看书', weight: 'light' }]);

    await harness.draw.draw('2026-12-11');
    const second = await harness.draw.draw('2026-12-11');

    expect(second.entries).toHaveLength(0);
  });

  it('库里没有可抽任务时说明原因，且不拿空候选问 AI', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toEqual([]);
    expect(result.reasons['2026-12-11']).toBe('库里没有可抽取的任务');
    expect(advisor.calls).toHaveLength(0);
  });

  it('当天窗口被忙碌时段占满时不抽任务', async () => {
    const harness = createHarness();
    await seedFlexible(harness, [{ title: '看书', weight: 'light' }]);
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:00', end: '22:00', label: '全天会议' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toEqual([]);
    expect(result.reasons['2026-12-11']).toContain('没有空闲时段');
  });

  it('按子任务粒度抽取', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawGranularity: 'subtask' });
    const parent = await harness.taskPool.createTask({ title: '读厚书', kind: 'flexible' });
    await harness.taskPool.addSubtask(parent.id, { title: '第一章', kind: 'flexible' });
    await harness.taskPool.addSubtask(parent.id, { title: '第二章', kind: 'flexible' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(2);
    const picked = await harness.tasks.get(result.entries[0]?.taskId ?? '');
    expect(picked?.parentId).toBe(parent.id);
  });
});

describe('draw 标签比例（FR-16）', () => {
  async function seedTagged(harness: Harness, workFirst: boolean) {
    const work = ['写周报', '改方案', '回邮件'];
    const personal = ['看书', '散步', '整理相册'];
    for (const title of workFirst ? [...work, ...personal] : [...personal, ...work]) {
      const tags = work.includes(title) ? ['work'] : ['personal'];
      await harness.taskPool.createTask({ title, kind: 'flexible', tags });
    }
  }

  it('上班日抽 3 条时七成工作三成个人', async () => {
    const harness = createHarness();
    await seedTagged(harness, false);

    const result = await harness.draw.draw('2026-12-11', { count: 3 });

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.filter((task) => task?.tags.includes('work'))).toHaveLength(2);
    expect(picked.filter((task) => task?.tags.includes('personal'))).toHaveLength(1);
  });

  it('切成周末后比例反转', async () => {
    const harness = createHarness();
    await seedTagged(harness, true);
    await harness.dayContext.setDayType('2026-12-11', 'weekend');

    const result = await harness.draw.draw('2026-12-11', { count: 3 });

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.filter((task) => task?.tags.includes('work'))).toHaveLength(1);
    expect(picked.filter((task) => task?.tags.includes('personal'))).toHaveLength(2);
  });

  it('设置里改比例后按新比例抽', async () => {
    const harness = createHarness();
    await seedTagged(harness, true);
    await harness.settingsService.updateSettings({ workdayTagRatio: { work: 0, personal: 1 } });

    const result = await harness.draw.draw('2026-12-11', { count: 3 });

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.every((task) => task?.tags.includes('personal'))).toBe(true);
  });
});

describe('draw 空闲缝隙（FR-42）', () => {
  it('预估耗时放不进缝隙的任务不进入抽取', async () => {
    const harness = createHarness([0], undefined, { clockIso: '2026-12-11T08:45:00+08:00' });
    await harness.taskPool.createTask({
      title: '写长文',
      kind: 'flexible',
      weight: 'heavy',
      estimatedMinutes: 60,
    });
    await harness.taskPool.createTask({
      title: '回消息',
      kind: 'flexible',
      weight: 'light',
      estimatedMinutes: 20,
    });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:30', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(1);
    expect((await harness.tasks.get(result.entries[0]?.taskId ?? ''))?.title).toBe('回消息');
  });

  it('没填预估耗时的任务不受缝隙长度限制', async () => {
    const harness = createHarness([0], undefined, { clockIso: '2026-12-11T08:45:00+08:00' });
    await harness.taskPool.createTask({ title: '写长文', kind: 'flexible', weight: 'heavy' });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:30', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toHaveLength(1);
  });

  it('缝隙碎片化时优先轻量与中等任务', async () => {
    const harness = createHarness([0], undefined, { clockIso: '2026-12-11T08:45:00+08:00' });
    await harness.taskPool.createTask({ title: '中等活', kind: 'flexible', weight: 'medium' });
    await harness.taskPool.createTask({ title: '小活', kind: 'flexible', weight: 'light' });
    await harness.taskPool.createTask({ title: '硬骨头', kind: 'flexible', weight: 'heavy' });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:45', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    const picked = await Promise.all(result.entries.map((entry) => harness.tasks.get(entry.taskId)));
    expect(picked.map((task) => task?.weight).sort()).toEqual(['light', 'medium']);
  });

  it('所有任务都放不进缝隙时说明原因', async () => {
    const harness = createHarness([0], undefined, { clockIso: '2026-12-11T08:45:00+08:00' });
    await harness.taskPool.createTask({
      title: '写长文',
      kind: 'flexible',
      estimatedMinutes: 120,
    });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:45', end: '22:00', label: '外出' });

    const result = await harness.draw.draw('2026-12-11');

    expect(result.entries).toEqual([]);
    expect(result.reasons['2026-12-11']).toContain('放不下');
  });

  it('手动放进今日不受缝隙限制', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({
      title: '写长文',
      kind: 'flexible',
      estimatedMinutes: 120,
    });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:45', end: '22:00', label: '外出' });

    const entry = await harness.draw.drawSpecific('2026-12-11', task.id);

    expect(entry.taskId).toBe(task.id);
  });
});

describe('drawSpecific', () => {
  it('把在库任务放进今日列表', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    const entry = await harness.draw.drawSpecific('2026-12-11', task.id);

    expect(entry.source).toBe('manual');
    expect((await harness.tasks.get(task.id))?.status).toBe('today');
  });

  it('固定项不能手动放进今日列表', async () => {
    const harness = createHarness();
    const routine = await harness.routines.createRoutine({
      title: '背单词',
      kind: 'routine',
      cycle: 'daily',
    });

    await expect(harness.draw.drawSpecific('2026-12-11', routine.id)).rejects.toThrow(ConflictError);
  });

  it('已在今日列表的任务不能重复放入', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    await harness.draw.drawSpecific('2026-12-11', task.id);

    await expect(harness.draw.drawSpecific('2026-12-11', task.id)).rejects.toThrow(ConflictError);
  });
});

describe('AI 抽取引擎（FR-17 / FR-70 / FR-72）', () => {
  async function titles(harness: Harness, entries: { taskId: string }[]): Promise<string[]> {
    const tasks = await Promise.all(entries.map((entry) => harness.tasks.get(entry.taskId)));
    return tasks.map((task) => task?.title ?? '');
  }

  it('引擎为规则时不调用 advisor', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible', weight: 'light' });

    await harness.draw.draw('2026-12-11');

    expect(advisor.calls).toHaveLength(0);
  });

  it('引擎为 AI 时按建议顺序抽取，每个节点调用一次', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'medium' });
    const b = await harness.taskPool.createTask({ title: 'B', kind: 'flexible', weight: 'medium' });
    await harness.taskPool.createTask({ title: 'C', kind: 'flexible', weight: 'medium' });
    const a = (await harness.tasks.list({ status: ['pool'] })).find((task) => task.title === 'A');
    advisor.suggestions = [
      { taskId: b.id, reason: '适合今天', recommendedSlot: null },
      { taskId: a?.id ?? '', reason: '备选', recommendedSlot: null },
    ];

    const result = await harness.draw.draw('2026-12-11', { count: 2 });

    expect(advisor.calls).toHaveLength(1);
    expect(await titles(harness, result.entries)).toEqual(['B', 'A']);
  });

  it('建议里的非法任务被忽略，名额用规则补齐', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const a = await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'medium' });
    await harness.taskPool.createTask({ title: 'B', kind: 'flexible', weight: 'medium' });
    await harness.taskPool.createTask({ title: 'C', kind: 'flexible', weight: 'medium' });
    advisor.suggestions = [
      { taskId: 'not-in-pool', reason: '幻觉', recommendedSlot: null },
      { taskId: a.id, reason: '推荐', recommendedSlot: null },
    ];

    const result = await harness.draw.draw('2026-12-11', { count: 2 });

    expect(result.entries).toHaveLength(2);
    expect(result.entries.some((entry) => entry.taskId === a.id)).toBe(true);
  });

  it('建议全是硬骨头时强制换入一条轻量（FR-72 多样性）', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const h1 = await harness.taskPool.createTask({ title: 'H1', kind: 'flexible', weight: 'heavy' });
    const h2 = await harness.taskPool.createTask({ title: 'H2', kind: 'flexible', weight: 'heavy' });
    await harness.taskPool.createTask({ title: 'L', kind: 'flexible', weight: 'light' });
    advisor.suggestions = [
      { taskId: h1.id, reason: '', recommendedSlot: null },
      { taskId: h2.id, reason: '', recommendedSlot: null },
    ];

    const result = await harness.draw.draw('2026-12-11', { count: 2 });
    const picked = await titles(harness, result.entries);

    expect(picked).toHaveLength(2);
    expect(picked).toContain('L');
    expect(picked).not.toContain('H2');
  });

  it('建议超过名额时截断', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const tasks = [];
    for (const title of ['A', 'B', 'C']) {
      tasks.push(await harness.taskPool.createTask({ title, kind: 'flexible', weight: 'medium' }));
    }
    advisor.suggestions = tasks.map((task) => ({ taskId: task.id, reason: '', recommendedSlot: null }));

    const result = await harness.draw.draw('2026-12-11', { count: 2 });

    expect(result.entries).toHaveLength(2);
  });

  it('建议带时段时写入今日条目', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor, { clockIso: '2026-12-11T08:00:00+08:00' });
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const a = await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'medium' });
    advisor.suggestions = [{ taskId: a.id, reason: '上午精神好', recommendedSlot: { start: '09:00', end: '10:00' } }];

    const result = await harness.draw.draw('2026-12-11', { count: 1 });

    expect(result.entries[0]?.recommendedSlot).toEqual({ start: '09:00', end: '10:00' });
  });

  it('AI 把时段排进午休时丢掉，交给规则排布', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor, { clockIso: '2026-12-11T08:00:00+08:00' });
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const a = await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'medium' });
    advisor.suggestions = [
      { taskId: a.id, reason: '午后专注', recommendedSlot: { start: '13:00', end: '14:00' } },
    ];

    const entry = (await harness.draw.draw('2026-12-11', { count: 1 })).entries[0];
    const slot = entry?.recommendedSlot ?? null;

    expect(slot).not.toBeNull();
    if (slot !== null) {
      expect(slot.start >= '14:00' || slot.end <= '12:00').toBe(true);
    }
    expect(entry?.aiReason).toBe('午后专注');
  });

  it('AI 把时段排到窗口起点之前或已经过去的时刻也丢掉', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor, { clockIso: '2026-12-11T10:30:00+08:00' });
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const a = await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'medium' });
    advisor.suggestions = [
      { taskId: a.id, reason: '早上做', recommendedSlot: { start: '08:00', end: '09:00' } },
    ];

    const entry = (await harness.draw.draw('2026-12-11', { count: 1 })).entries[0];
    const slot = entry?.recommendedSlot ?? null;

    expect(slot?.start).toBe('10:30');
  });

  it('AI 调用失败时退回规则抽取', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    advisor.error = new Error('网络不通');
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });
    await harness.taskPool.createTask({ title: 'B', kind: 'flexible', weight: 'medium' });
    await harness.taskPool.createTask({ title: 'C', kind: 'flexible', weight: 'medium' });

    const result = await harness.draw.draw('2026-12-11', { count: 2 });

    expect(result.entries).toHaveLength(2);
    expect(result.reasons.fallback).toContain('规则');
  });

  it('AI 建议为空时也退回规则抽取', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });

    const result = await harness.draw.draw('2026-12-11', { count: 1 });

    expect(result.entries).toHaveLength(1);
    expect(result.reasons.fallback).toContain('规则');
  });
});

describe('AI 引擎未接线', () => {
  it('选了 AI 引擎但没配 advisor 时退回规则并说明', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });

    const result = await harness.draw.draw('2026-12-11', { count: 1 });

    expect(result.entries).toHaveLength(1);
    expect(result.reasons.fallback).toContain('未配置 AI');
  });
});

describe('AI 理由写入今日条目', () => {
  it('建议带理由时存进条目', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    const a = await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'medium' });
    advisor.suggestions = [{ taskId: a.id, reason: '上午精力最好', recommendedSlot: null }];

    const result = await harness.draw.draw('2026-12-11', { count: 1 });

    expect(result.entries[0]?.aiReason).toBe('上午精力最好');
  });

  it('退回规则抽取时理由为空', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    advisor.error = new Error('超时');
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });

    const result = await harness.draw.draw('2026-12-11', { count: 1 });

    expect(result.entries[0]?.aiReason).toBe('');
  });

  it('没配 advisor 时理由为空', async () => {
    const harness = createHarness();
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });

    const result = await harness.draw.draw('2026-12-11', { count: 1 });

    expect(result.entries[0]?.aiReason).toBe('');
  });
});

describe('prepareAiInput（把 AI 调用挪出写入队列）', () => {
  it('给出与抽取一致的候选：排除已在今日与缝隙放不下的', async () => {
    const harness = createHarness();
    const inToday = await harness.taskPool.createTask({ title: '已在今日', kind: 'flexible' });
    await harness.draw.drawSpecific('2026-12-11', inToday.id);
    const fits = await harness.taskPool.createTask({ title: '放得下', kind: 'flexible', estimatedMinutes: 30 });
    await harness.taskPool.createTask({ title: '放不下', kind: 'flexible', estimatedMinutes: 600 });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:00', end: '16:00' });

    const input = await harness.draw.prepareAiInput('2026-12-11');

    expect(input.candidates.map((task) => task.id)).toEqual([fits.id]);
    expect(input.settings.drawCountMin).toBe(2);
    expect(input.context.busyBlocks).toHaveLength(1);
  });

  it('当天没有空闲时段时候选为空', async () => {
    const harness = createHarness();
    await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });
    await harness.dayContext.addBusyBlock('2026-12-11', { start: '09:00', end: '22:00' });

    const input = await harness.draw.prepareAiInput('2026-12-11');

    expect(input.candidates).toEqual([]);
  });

  it('只读，不改任务状态', async () => {
    const harness = createHarness();
    const task = await harness.taskPool.createTask({ title: '看书', kind: 'flexible' });

    await harness.draw.prepareAiInput('2026-12-11');

    expect((await harness.taskPool.getTask(task.id)).status).toBe('pool');
    expect(await harness.today.getToday('2026-12-11')).toHaveLength(0);
  });
});

describe('draw 接受外部传入的建议', () => {
  it('给了建议就不再调顾问，理由照样落库', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor, { clockIso: '2026-12-11T08:00:00+08:00' });
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });
    const b = await harness.taskPool.createTask({ title: 'B', kind: 'flexible', weight: 'medium' });

    const result = await harness.draw.draw('2026-12-11', {
      count: 2,
      suggestions: [{ taskId: b.id, reason: '先做它', recommendedSlot: { start: '09:00', end: '10:00' } }],
    });

    expect(advisor.calls).toHaveLength(0);
    expect(result.entries.map((entry) => entry.taskId)).toContain(b.id);
    expect(result.entries.find((entry) => entry.taskId === b.id)?.aiReason).toBe('先做它');
    expect(result.entries.find((entry) => entry.taskId === b.id)?.recommendedSlot).toEqual({
      start: '09:00',
      end: '10:00',
    });
  });

  it('建议为空数组时退回规则并说明', async () => {
    const advisor = new FakeAdvisor();
    const harness = createHarness([0], advisor);
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });

    const result = await harness.draw.draw('2026-12-11', { count: 1, suggestions: [] });

    expect(advisor.calls).toHaveLength(0);
    expect(result.entries).toHaveLength(1);
    expect(result.reasons.fallback).toContain('规则');
  });

  it('建议里的非法 id 被丢掉后用规则补齐', async () => {
    const harness = createHarness([0], new FakeAdvisor());
    await harness.settingsService.updateSettings({ drawEngine: 'ai' });
    await harness.taskPool.createTask({ title: 'A', kind: 'flexible', weight: 'light' });

    const result = await harness.draw.draw('2026-12-11', {
      count: 1,
      suggestions: [{ taskId: 'ghost', reason: '', recommendedSlot: null }],
    });

    expect(result.entries).toHaveLength(1);
    expect(result.reasons.fallback).toContain('规则');
  });
});
