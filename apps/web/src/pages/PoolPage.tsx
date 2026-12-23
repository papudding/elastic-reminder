import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { tagLabel, toUserMessage, type Task } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { fetchPoolPage } from '../data/pageClient';
import { localDate } from '../app/format';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { useRefresh, useRegisterRefresh, useTabRead } from '../app/RefreshContext';
import { groupChildren, matchesFilter, type PoolFilter } from '../app/tasks';
import { collectTagStats, matchesTagFilter, type TagFilter } from '../app/tags';
import {
  draftToCreateTaskInput,
  emptyTaskDraft,
  type TaskDraft,
} from '../app/taskDraft';
import { PoolTaskCard } from '../components/PoolTaskCard';
import { TaskFormFields } from '../components/TaskFormFields';
import { ErrorPanel } from '../components/ErrorPanel';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';

const FILTERS: { key: PoolFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'light', label: '轻量' },
  { key: 'stale', label: '滞留' },
  { key: 'frozen', label: '冷冻区' },
  { key: 'archived', label: '已归档' },
];

/** 标题、标签 key / 中文名、子任务标题都参与搜索，免得只记得子任务名就搜不到。 */
function matchesKeyword(task: Task, keyword: string, subtasks: Task[]): boolean {
  if (task.title.toLowerCase().includes(keyword)) {
    return true;
  }
  if (
    task.tags.some(
      (tag) =>
        tag.toLowerCase().includes(keyword) || tagLabel(tag).toLowerCase().includes(keyword),
    )
  ) {
    return true;
  }
  return subtasks.some((subtask) => subtask.title.toLowerCase().includes(keyword));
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
  /** 读失败说「连不上服务端」，写失败只是这次没成功。 */
  const [errorKind, setErrorKind] = useState<'load' | 'action'>('load');
  const [tagFilter, setTagFilter] = useState<TagFilter | null>(null);
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState<string[]>(readRecents);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [, setHasLoaded] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const hasLoadedRef = useRef(false);
  const errorKindRef = useRef<'load' | 'action'>('load');
  const runRead = useTabRead();

  // 按 / 直接跳到搜索框；正在别的输入框里打字时不抢。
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

  const readPool = useCallback(async () => {
    // 一个聚合接口拿全，少十几个往返（Tailscale 上每跳 100~200ms）。
    const { tasks: all, stale: report } = await fetchPoolPage(localDate());
    const nextTasks = all.filter(
      (task) =>
        task.kind === 'flexible' &&
        task.parentId === null &&
        (task.status === 'pool' ||
          task.status === 'today' ||
          task.status === 'frozen' ||
          task.status === 'archived'),
    );
    setTasks(nextTasks);
    setChildren(groupChildren(all));
    setStaleIds(new Set(report.remind.map((task) => task.id)));
    setFreezeIds(new Set(report.freeze.map((task) => task.id)));
    hasLoadedRef.current = true;
    setHasLoaded(true);
    setRefreshError(null);
    if (errorKindRef.current === 'load') {
      setError(null);
    }
  }, []);

  const handleReadFailure = useCallback((reason: unknown) => {
    const message = toUserMessage(reason);
    if (hasLoadedRef.current) {
      setRefreshError(message);
      return;
    }
    errorKindRef.current = 'load';
    setErrorKind('load');
    setError(message);
  }, []);

  const showActionError = useCallback((reason: unknown) => {
    errorKindRef.current = 'action';
    setErrorKind('action');
    setError(toUserMessage(reason));
  }, []);

  // 对话后自动补读：锁占用时按 R-12 跳过本轮。
  useRefreshOnChat(() => { void runRead(readPool).catch(handleReadFailure); });

  // 首次进入与写操作 bump version 后自动补读：锁占用时按 R-12 跳过本轮。
  useEffect(() => {
    void runRead(readPool).catch(handleReadFailure);
  }, [runRead, readPool, handleReadFailure, version]);

  // 页签切回任务库时后台补一次读：锁占用时按 R-12 跳过本轮。
  useEffect(() => {
    function onShown(event: Event): void {
      if ((event as CustomEvent<string>).detail !== 'pool') {
        return;
      }
      void runRead(readPool).catch(handleReadFailure);
    }
    window.addEventListener('app:tab-shown', onShown);
    return () => window.removeEventListener('app:tab-shown', onShown);
  }, [runRead, readPool, handleReadFailure]);

  useRegisterRefresh(async () => {
    try {
      await readPool();
    } catch (reason: unknown) {
      handleReadFailure(reason);
    }
  });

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
    } catch (reason: unknown) {
      showActionError(reason);
      return;
    } finally {
      setSaving(false);
    }
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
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
      showActionError(reason);
    }
  }

  async function freezeNow(): Promise<void> {
    try {
      await container.stale.freezeStale();
    } catch (reason: unknown) {
      showActionError(reason);
      return;
    }
    setError(null);
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
  }

  const visible = tasks.filter((task) => matchesFilter(task, filter, staleIds));
  if (filter === 'archived') {
    visible.sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
  } else if (sweepSort) {
    visible.sort((a, b) => a.lastTouchedAt.localeCompare(b.lastTouchedAt));
  }

  // 标签栏只看状态筛选后的任务；计数不受关键词影响，点一下就知道会剩下多少。
  const tagStats = collectTagStats(visible);
  const untaggedCount = visible.filter((task) => task.tags.length === 0).length;
  const tagSuggestions = collectTagStats(tasks).map((stat) => stat.tag);

  useEffect(() => {
    if (tagFilter === null) {
      return;
    }
    const exists =
      tagFilter.kind === 'untagged'
        ? visible.some((task) => task.tags.length === 0)
        : tagStats.some((stat) => stat.tag === tagFilter.tag);
    if (!exists) {
      setTagFilter(null);
    }
  }, [tagFilter, tagStats, visible]);

  function toggleTag(next: TagFilter): void {
    setTagFilter((current) => {
      if (current === null) {
        return next;
      }
      if (current.kind === 'untagged') {
        return next.kind === 'untagged' ? null : next;
      }
      return next.kind === 'tag' && current.tag === next.tag ? null : next;
    });
  }

  const keyword = query.trim().toLowerCase();
  const tagScoped = visible.filter((task) => matchesTagFilter(task, tagFilter));
  const matched =
    keyword === ''
      ? tagScoped
      : tagScoped.filter((task) => matchesKeyword(task, keyword, children[task.id] ?? []));

  return (
    <section className="page page-pool">
      <div className="page-head">
        <div className="page-head-main">
          <h2 className="page-title">任务库</h2>
          <p className="page-sub">在库 {tasks.length} 条 · 滞留 {staleIds.size} 条</p>
        </div>
        {!formOpen && (
          <button type="button" className="btn btn-primary" onClick={() => setFormOpen(true)}>
            记一条
          </button>
        )}
      </div>
      <p className="page-description" ref={descRef}>弹性任务池：想做但不必今天做的事，抽取的唯一来源。</p>
      <RefreshErrorNotice message={refreshError} afterRef={descRef} />

      {staleIds.size > 0 && filter !== 'stale' && filter !== 'archived' && (
        <p className="notice">
          {staleIds.size} 条任务超过一年没触动，这事儿还想去吗？
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFilter('stale');
              setTagFilter(null);
            }}
          >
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

      {tagStats.length > 0 && (
        <div className="tag-bar" role="group" aria-label="按标签筛选">
          <span className="tag-bar-label">标签</span>
          {tagStats.map(({ tag, count }) => {
            const active = tagFilter !== null && tagFilter.kind === 'tag' && tagFilter.tag === tag;
            return (
              <button
                key={tag}
                type="button"
                className={active ? 'chip chip-sm chip-on' : 'chip chip-sm'}
                aria-pressed={active}
                onClick={() => toggleTag({ kind: 'tag', tag })}
              >
                #{tagLabel(tag)}
                <span className="chip-count">{count}</span>
              </button>
            );
          })}
          {untaggedCount > 0 && (
            <button
              type="button"
              className={tagFilter?.kind === 'untagged' ? 'chip chip-sm chip-on' : 'chip chip-sm'}
              aria-pressed={tagFilter?.kind === 'untagged'}
              onClick={() => toggleTag({ kind: 'untagged' })}
            >
              无标签
              <span className="chip-count">{untaggedCount}</span>
            </button>
          )}
        </div>
      )}

      <div className="row">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={filter === item.key ? 'chip chip-on' : 'chip'}
            onClick={() => {
              setFilter(item.key);
              setTagFilter(null);
            }}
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
            tagSuggestions={tagSuggestions}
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
      ) : null}

      {error !== null && (
        <ErrorPanel
          message={error}
          title={errorKind === 'action' ? '这次操作没成功' : undefined}
          onRetry={() => {
            void runRead(readPool)
              .then((outcome) => {
                if (outcome === 'done') setError(null);
              })
              .catch(handleReadFailure);
          }}
        />
      )}

      {visible.length === 0 && <div className="empty-state">{EMPTY_TEXT[filter]}</div>}

      {visible.length > 0 && matched.length === 0 && (
        <div className="empty-state">
          {query.trim() === '' ? '这个标签下没有任务' : `没有匹配「${query.trim()}」的任务`}
          {query !== '' && (
            <button type="button" className="btn" onClick={() => setQuery('')}>
              清除搜索
            </button>
          )}
        </div>
      )}

      <div className="pool-grid">
        {matched.map((task) => (
          <PoolTaskCard
            key={task.id}
            task={task}
            subtasks={children[task.id] ?? []}
            readOnly={task.status === 'archived'}
            tagSuggestions={tagSuggestions}
            onChanged={() => {
              // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
              bump();
            }}
          />
        ))}
      </div>
    </section>
  );
}
