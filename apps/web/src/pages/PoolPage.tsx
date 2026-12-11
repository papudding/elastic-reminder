import { useCallback, useEffect, useState } from 'react';
import type { Task, TaskWeight } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { groupChildren } from '../app/tasks';
import { PoolTaskCard } from '../components/PoolTaskCard';

type PoolFilter = 'all' | 'work' | 'personal' | 'light' | 'stale' | 'frozen';

const FILTERS: { key: PoolFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'work', label: '工作' },
  { key: 'personal', label: '个人' },
  { key: 'light', label: '轻量' },
  { key: 'stale', label: '滞留' },
  { key: 'frozen', label: '冷冻区' },
];

function matchesFilter(task: Task, filter: PoolFilter, staleIds: Set<string>): boolean {
  if (filter === 'work') {
    return task.tags.includes('work');
  }
  if (filter === 'personal') {
    return task.tags.includes('personal');
  }
  if (filter === 'light') {
    return task.weight === 'light';
  }
  if (filter === 'stale') {
    return staleIds.has(task.id);
  }
  if (filter === 'frozen') {
    return task.status === 'frozen';
  }
  return task.status !== 'frozen';
}

/** FR-01～FR-04 / FR-93：弹性任务库，按类型筛选。 */
export function PoolPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [children, setChildren] = useState<Record<string, Task[]>>({});
  const [filter, setFilter] = useState<PoolFilter>('all');
  const [staleIds, setStaleIds] = useState<Set<string>>(new Set());
  const [freezeIds, setFreezeIds] = useState<Set<string>>(new Set());
  const [sweepSort, setSweepSort] = useState(false);
  const [title, setTitle] = useState('');
  const [weight, setWeight] = useState<TaskWeight>('medium');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [all, remind, settings] = await Promise.all([
      container.taskPool.listPool(),
      container.stale.listRemindCandidates(),
      container.settings.getSettings(),
    ]);
    setTasks(
      all.filter(
        (task) =>
          task.kind === 'flexible' &&
          task.parentId === null &&
          (task.status === 'pool' || task.status === 'today' || task.status === 'frozen'),
      ),
    );
    setChildren(groupChildren(all));
    setStaleIds(new Set(remind.map((task) => task.id)));
    const freezable = await container.stale.scanStale(settings.staleFreezeDays);
    setFreezeIds(new Set(freezable.map((task) => task.id)));
  }, [container]);

  useEffect(() => {
    void load().catch((reason: unknown) => setError(toUserMessage(reason)));
  }, [load, version]);

  async function addTask(): Promise<void> {
    try {
      await container.taskPool.createTask({ title, kind: 'flexible', weight });
      setTitle('');
      setError(null);
      await load();
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  async function freezeNow(): Promise<void> {
    try {
      await container.stale.freezeStale();
      setError(null);
      await load();
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  const visible = tasks.filter((task) => matchesFilter(task, filter, staleIds));
  if (sweepSort) {
    visible.sort((a, b) => a.lastTouchedAt.localeCompare(b.lastTouchedAt));
  }

  return (
    <section className="page">
      <h2 className="page-title">任务库</h2>
      <p className="page-description">弹性任务池：想做但不必今天做的事，抽取的唯一来源。</p>

      {staleIds.size > 0 && filter !== 'stale' && (
        <p className="notice">
          {staleIds.size} 条任务超过一年没触动，这事儿还想去吗？
          <button type="button" className="btn" onClick={() => setFilter('stale')}>
            只看滞留
          </button>
        </p>
      )}

      {freezeIds.size > 0 && filter !== 'frozen' && (
        <p className="notice">
          {freezeIds.size} 条任务超过半年没碰，可以先冷冻起来不占视野。
          <button type="button" className="btn" onClick={() => void freezeNow()}>
            一键冷冻
          </button>
        </p>
      )}

      <div className="row">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={filter === item.key ? 'chip chip-on' : 'chip'}
            onClick={() => setFilter(item.key)}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          className={sweepSort ? 'chip chip-on' : 'chip'}
          onClick={() => setSweepSort((current) => !current)}
        >
          最久未触动在前
        </button>
      </div>

      <div className="row">
        <input
          className="input"
          value={title}
          placeholder="新增任务"
          onChange={(event) => setTitle(event.target.value)}
        />
        <select
          className="input"
          value={weight}
          onChange={(event) => setWeight(event.target.value as TaskWeight)}
        >
          <option value="light">轻量</option>
          <option value="medium">中等</option>
          <option value="heavy">硬骨头</option>
        </select>
        <button type="button" className="btn btn-primary" onClick={() => void addTask()}>
          添加
        </button>
      </div>

      {error !== null && <p className="notice notice-error">{error}</p>}

      {visible.length === 0 && (
        <div className="empty-state">{filter === 'frozen' ? '冷冻区是空的' : '库里还没有任务'}</div>
      )}

      {visible.map((task) => (
        <PoolTaskCard
          key={task.id}
          task={task}
          subtasks={children[task.id] ?? []}
          onChanged={() => {
            void load();
            bump();
          }}
        />
      ))}
    </section>
  );
}
