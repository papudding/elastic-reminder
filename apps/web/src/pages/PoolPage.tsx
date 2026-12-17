import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Task } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { fetchPoolPage } from '../data/pageClient';
import { localDate } from '../app/format';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { useRefresh } from '../app/RefreshContext';
import { groupChildren, matchesFilter, type PoolFilter } from '../app/tasks';
import {
  draftToCreateTaskInput,
  emptyTaskDraft,
  type TaskDraft,
} from '../app/taskDraft';
import { PoolTaskCard } from '../components/PoolTaskCard';
import { TaskFormFields } from '../components/TaskFormFields';

const FILTERS: { key: PoolFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'work', label: '工作' },
  { key: 'personal', label: '个人' },
  { key: 'light', label: '轻量' },
  { key: 'stale', label: '滞留' },
  { key: 'frozen', label: '冷冻区' },
  { key: 'archived', label: '已归档' },
];

const GROUPS: { key: string; label: string; test: (task: Task) => boolean }[] = [
  { key: 'work', label: '工作', test: (task) => task.tags.includes('work') },
  {
    key: 'personal',
    label: '个人',
    test: (task) => !task.tags.includes('work') && task.tags.includes('personal'),
  },
  {
    key: 'none',
    label: '未分类',
    test: (task) => !task.tags.includes('work') && !task.tags.includes('personal'),
  },
];

const TAG_LABEL: Record<string, string> = { work: '工作', personal: '个人' };

/** 标题、标签、子任务标题都参与搜索，免得只记得子任务名就搜不到。 */
function matchesKeyword(task: Task, keyword: string, subtasks: Task[]): boolean {
  if (task.title.toLowerCase().includes(keyword)) {
    return true;
  }
  if (task.tags.some((tag) => (TAG_LABEL[tag] ?? tag).toLowerCase().includes(keyword))) {
    return true;
  }
  return subtasks.some((subtask) => subtask.title.toLowerCase().includes(keyword));
}

const COLLAPSE_KEY = 'elastic-reminder.pool-collapsed';

/** 折叠状态存本地；读不到就当没设置过，走默认策略。 */
function readCollapsed(): Set<string> | null {
  try {
    const raw = window.localStorage.getItem(COLLAPSE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return null;
    }
    return new Set(parsed.filter((value): value is string => typeof value === 'string'));
  } catch {
    return null;
  }
}

function writeCollapsed(keys: Set<string>): void {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...keys]));
  } catch {
    // 隐私模式等场景存不下，忽略即可，不影响本次操作
  }
}

const RECENT_KEY = 'elastic-reminder.pool-recent';

/** 最近搜过的词，最多留三条，够点回来就行。 */
function readRecents(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((value): value is string => typeof value === 'string').slice(0, 3);
  } catch {
    return [];
  }
}

function writeRecents(values: string[]): void {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(values));
  } catch {
    // 存不下就算了，不影响这次搜索
  }
}

const EMPTY_TEXT: Record<PoolFilter, string> = {
  all: '库里还没有任务',
  work: '没有工作类任务',
  personal: '没有个人类任务',
  light: '没有轻量任务',
  stale: '没有滞留任务',
  frozen: '冷冻区是空的',
  archived: '还没有归档的任务',
};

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
  const [sweep, setSweep] = useState<{ count: number; oldestDays: number | null } | null>(null);
  const [draft, setDraft] = useState<TaskDraft>(emptyTaskDraft);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedGroups, setClosedGroups] = useState<Set<string> | null>(readCollapsed);
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState<string[]>(readRecents);
  const searchRef = useRef<HTMLInputElement>(null);

  // 按 / 直接跳到搜索框；正在别的输入框里打字时不抢。
  useRefreshOnChat(() => { void load(); });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function rememberQuery(text: string): void {
    const value = text.trim();
    if (value === '') {
      return;
    }
    const next = [value, ...recents.filter((item) => item !== value)].slice(0, 3);
    setRecents(next);
    writeRecents(next);
  }

  const load = useCallback(async () => {
    // 一个聚合接口拿全，少十几个往返（Tailscale 上每跳 100~200ms）。
    const { tasks: all, stale: report } = await fetchPoolPage(localDate());
    setTasks(
      all.filter(
        (task) =>
          task.kind === 'flexible' &&
          task.parentId === null &&
          (task.status === 'pool' ||
            task.status === 'today' ||
            task.status === 'frozen' ||
            task.status === 'archived'),
      ),
    );
    setChildren(groupChildren(all));
    setStaleIds(new Set(report.remind.map((task) => task.id)));
    setFreezeIds(new Set(report.freeze.map((task) => task.id)));
  }, [container]);

  useEffect(() => {
    void load().catch((reason: unknown) => setError(toUserMessage(reason)));
  }, [load, version]);

  // 页签切回任务库时后台补一次读。
  useEffect(() => {
    function onShown(event: Event): void {
      if ((event as CustomEvent<string>).detail !== 'pool') {
        return;
      }
      void load().catch(() => undefined);
    }
    window.addEventListener('app:tab-shown', onShown);
    return () => window.removeEventListener('app:tab-shown', onShown);
  }, [load]);

  async function addTask(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (saving || draft.title.trim() === '') {
      return;
    }
    setSaving(true);
    try {
      await container.taskPool.createTask(draftToCreateTaskInput(draft));
      setDraft(emptyTaskDraft());
      setFormOpen(false);
      setError(null);
      await load();
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  /** FR-62：季度扫库——走服务侧排序，再把最久没动的那条摆到眼前。 */
  async function runSweep(): Promise<void> {
    try {
      const ordered = await container.stale.quarterlySweep();
      const oldest = ordered[0];
      setSweepSort(true);
      setSweep({
        count: ordered.length,
        oldestDays:
          oldest === undefined
            ? null
            : Math.max(0, Math.floor((Date.now() - Date.parse(oldest.lastTouchedAt)) / 86_400_000)),
      });
      setError(null);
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
  if (filter === 'archived') {
    visible.sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
  } else if (sweepSort) {
    visible.sort((a, b) => a.lastTouchedAt.localeCompare(b.lastTouchedAt));
  }

  const keyword = query.trim().toLowerCase();
  const matched =
    keyword === ''
      ? visible
      : visible.filter((task) => matchesKeyword(task, keyword, children[task.id] ?? []));

  // 有带标签的任务时，「未分类」默认收起；只有它一条路时不能收，否则首屏是空的。
  const hasLabelled = matched.some((task) =>
    GROUPS.slice(0, 2).some((group) => group.test(task)),
  );
  const closed = closedGroups ?? new Set(hasLabelled ? ['none'] : []);

  function toggleGroup(key: string, open: boolean): void {
    const next = new Set(closed);
    if (open) {
      next.delete(key);
    } else {
      next.add(key);
    }
    setClosedGroups(next);
    writeCollapsed(next);
  }

  return (
    <section className="page">
      <h2 className="page-title">任务库</h2>
      <p className="page-description">弹性任务池：想做但不必今天做的事，抽取的唯一来源。</p>

      {staleIds.size > 0 && filter !== 'stale' && filter !== 'archived' && (
        <p className="notice">
          {staleIds.size} 条任务超过一年没触动，这事儿还想去吗？
          <button type="button" className="btn" onClick={() => setFilter('stale')}>
            只看滞留
          </button>
        </p>
      )}

      {freezeIds.size > 0 && filter !== 'frozen' && filter !== 'archived' && (
        <p className="notice">
          {freezeIds.size} 条任务超过半年没碰，可以先冷冻起来不占视野。
          <button type="button" className="btn" onClick={() => void freezeNow()}>
            一键冷冻
          </button>
        </p>
      )}

      <div className="search-row">
        <div className="search-field">
          <input
            ref={searchRef}
            className="input search-input"
            value={query}
            placeholder="搜标题、标签、子任务"
            aria-label="搜索任务库"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                rememberQuery(query);
              }
            }}
          />
          {query === '' && (
            <kbd className="search-kbd" aria-hidden="true">
              /
            </kbd>
          )}
        </div>
        {query !== '' && (
          <button type="button" className="btn search-clear" onClick={() => setQuery('')}>
            清除
          </button>
        )}
      </div>

      {query === '' && recents.length > 0 && (
        <div className="search-recents">
          <span className="search-recents-label">最近搜过</span>
          {recents.map((item) => (
            <button key={item} type="button" className="chip" onClick={() => setQuery(item)}>
              {item}
            </button>
          ))}
        </div>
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
        <button type="button" className="chip" onClick={() => void runSweep()}>
          季度扫库
        </button>
      </div>

      {sweep !== null && (
        <p className="notice">
          季度扫库：在库 {sweep.count} 条
          {sweep.oldestDays === null
            ? '，库是空的'
            : sweep.oldestDays === 0
              ? '，都在今天动过'
              : `，最久的一条 ${sweep.oldestDays} 天没动`}
          。已经按最久未触动排前面。
          <button type="button" className="chip" onClick={() => setSweep(null)}>
            收起
          </button>
        </p>
      )}

      {formOpen ? (
        <form className="card add-form" onSubmit={(event) => void addTask(event)}>
          <TaskFormFields
            value={draft}
            autoFocusTitle
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          />
          <div className="card-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || draft.title.trim() === ''}
            >
              保存
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDraft(emptyTaskDraft());
                setFormOpen(false);
                setError(null);
              }}
            >
              取消
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn-primary add-trigger" onClick={() => setFormOpen(true)}>
          新增任务
        </button>
      )}

      {error !== null && <p className="notice notice-error">{error}</p>}

      {visible.length === 0 && <div className="empty-state">{EMPTY_TEXT[filter]}</div>}

      {visible.length > 0 && matched.length === 0 && (
        <div className="empty-state">
          没有匹配「{query.trim()}」的任务
          <button type="button" className="btn" onClick={() => setQuery('')}>
            清除搜索
          </button>
        </div>
      )}

      {GROUPS.map((group) => {
        const groupTasks = matched.filter(group.test);
        if (groupTasks.length === 0) {
          return null;
        }
        return (
          <details
            key={group.key}
            className="group"
            open={!closed.has(group.key)}
            onToggle={(event) => {
              // React 回写 open 属性也会触发 toggle，和期望值一致时忽略，别当成用户操作存盘。
              const nextOpen = event.currentTarget.open;
              if (nextOpen === !closed.has(group.key)) {
                return;
              }
              toggleGroup(group.key, nextOpen);
            }}
          >
            <summary>
              <span className="group-name">{group.label}</span>
              <span className="group-count">{groupTasks.length}</span>
              <span className="group-hint" />
            </summary>
            {groupTasks.map((task) => (
              <PoolTaskCard
                key={task.id}
                task={task}
                subtasks={children[task.id] ?? []}
                readOnly={task.status === 'archived'}
                onChanged={() => {
                  void load();
                  bump();
                }}
              />
            ))}
          </details>
        );
      })}
    </section>
  );
}
