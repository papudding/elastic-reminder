import { useCallback, useEffect, useRef, useState } from 'react';
import type { Cycle, DayContext, DayType, DrawCandidate, Settings, Task, TodayItem } from '@elastic-reminder/domain';
import {
  effectiveSchedulingRange,
  formatMinutes,
  schedulingWindow,
  SLOT_DEFAULT_MINUTES,
  toUserMessage,
  withLunchBreak,
} from '@elastic-reminder/domain';
import { slotChoices, unselectedToBusyBlocks } from '../app/freeSlots';
import { isRoutineTaskActive } from '../app/routineVisibility';
import { canUndoCompletion } from '../app/completion';
import { useContainer } from '../app/ContainerContext';
import { useLoading } from '../app/LoadingContext';
import { fetchTodayPage } from '../data/pageClient';
import { useRefreshOnChat } from '../app/useRefreshOnChat';
import { localDate } from '../app/format';
import { chineseDateLabel } from '../app/dateLabel';
import { pickReplacement } from '../app/quickSwap';
import type { AckInfo } from '../data/ackClient';
import { useRefresh, useRegisterRefresh, useTabRead } from '../app/RefreshContext';
import { groupChildren } from '../app/tasks';
import { nextFreeStart, todayConflictIds } from '../app/conflicts';
import { useDialogA11y } from '../app/useDialogA11y';
import { useHapticFeedback } from '../app/useHapticFeedback';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { packPointEntries } from '../app/timeline';
import { DayTimeline } from '../components/DayTimeline';
import { BusyBlockForm } from '../components/BusyBlockForm';
import { RoutineChecklist } from '../components/RoutineChecklist';
import { TodayCard } from '../components/TodayCard';
import { TodaySkeleton } from '../components/TodaySkeleton';
import { DrawingCard } from '../components/DrawingCard';
import { ErrorPanel } from '../components/ErrorPanel';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';
import type { TimelineEntry } from '../app/timeline';

const CYCLE_OPTIONS: { value: Cycle | null; label: string }[] = [
  { value: null, label: '跟随自然' },
  { value: 'daily', label: '按每天' },
  { value: 'weekday', label: '按工作日' },
  { value: 'weekend', label: '按周末' },
];

const DAY_TYPE_LABEL: Record<DayType, string> = { workday: '上班日', weekend: '周末' };

const VIEW_KEY = 'elastic-reminder.today-view';
const ITEM_TAB_KEY = 'elastic-reminder.today-item-tab';
type TodayView = 'list' | 'timeline';

function readView(): TodayView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'timeline' ? 'timeline' : 'list';
  } catch {
    // 隐私模式禁用存储时按列表走。
    return 'list';
  }
}

function saveView(view: TodayView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // 存不下来不影响使用。
  }
}

function currentTime(): string {
  return new Date().toTimeString().slice(0, 5);
}

export function TodayPage() {
  const container = useContainer();
  const { trigger: onHaptic } = useHapticFeedback();
  const { run: withLoading } = useLoading();
  const { version, bump } = useRefresh();
  const [date] = useState(() => localDate());
  const [items, setItems] = useState<TodayItem[]>([]);
  const [context, setContext] = useState<DayContext | null>(null);
  const [scheduling, setScheduling] = useState<Settings | null>(null);
  const [children, setChildren] = useState<Record<string, Task[]>>({});
  const [error, setError] = useState<string | null>(null);
  /** 读失败说「连不上服务端」，写失败只是这次没成功，别混成一句。 */
  const [errorKind, setErrorKind] = useState<'load' | 'action'>('load');
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const errorKindRef = useRef<'load' | 'action'>('load');
  const readyRef = useRef(false);
  const pageMetaRef = useRef<HTMLParagraphElement | null>(null);
  const runRead = useTabRead();
  const [overdue, setOverdue] = useState<{
    date: string;
    countedToday: number;
    tasks: { id: string; title: string; overdueCount: number }[];
  } | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<DrawCandidate[]>([]);
  const [drawNotice, setDrawNotice] = useState<string | null>(null);
  const [swapNotice, setSwapNotice] = useState<string | null>(null);
  const [doneNotice, setDoneNotice] = useState<{
    entryId: string;
    title: string;
    canUndo: boolean;
  } | null>(null);
  const [confirmComplete, setConfirmComplete] = useState<{
    item: TodayItem;
    progress: number;
  } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [drawStartedAt, setDrawStartedAt] = useState<number | null>(null);
  const drawToken = useRef(0);
  const [drawElapsed, setDrawElapsed] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);
  const [summary, setSummary] = useState<{ drawn: number; completed: number; returned: number } | null>(
    null,
  );
  const [slotSelection, setSlotSelection] = useState<Set<string> | null>(null);
  const [doneToday, setDoneToday] = useState(0);
  const [view, setView] = useState<TodayView>(readView);
  const [itemTab, setItemTab] = useState<'task' | 'routine'>(
    () => (localStorage.getItem(ITEM_TAB_KEY) === 'routine' ? 'routine' : 'task'),
  );
  function switchItemTab(tab: 'task' | 'routine'): void {
    setItemTab(tab);
    try {
      localStorage.setItem(ITEM_TAB_KEY, tab);
    } catch {
      // 存不了就只在本次会话生效。
    }
  }
  const [now, setNow] = useState(currentTime);

  // 摘要条上三个数字一眼看全：固定项和任务分开算。
  const fixedCount = items.filter((item) => item.entry.source === 'routine').length;

  function minutesOf(hhmm: string): number {
    const [hour = 0, minute = 0] = hhmm.split(':').map(Number);
    return hour * 60 + minute;
  }

  function endMinuteOf(item: TodayItem): number | null {
    const slot = item.entry.recommendedSlot;
    if (slot !== null) return minutesOf(slot.end);
    const fixed = item.task.fixedTime;
    return fixed === null || fixed === undefined ? null : minutesOf(fixed) + 30;
  }

  const nowMinute = minutesOf(now);
  const isOverdue = (item: TodayItem): boolean =>
    date === localDate() &&
    item.entry.completedAt === null &&
    item.entry.skippedAt === null &&
    (() => {
      const end = endMinuteOf(item);
      return end !== null && end <= nowMinute;
    })();
  // 首屏还在读数据时别先闪一下「今天还空着」。
  const [ready, setReady] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  /** 忙碌时段的删除也要二次确认（破坏性动作不能一步到位）。 */
  const [pendingBusyDelete, setPendingBusyDelete] = useState<string | null>(null);
  /** 固定项到点提醒的确认状态：只有服务端推过提醒的条目才有记录。 */
  const [acks, setAcks] = useState<Map<string, AckInfo>>(new Map());
  const replaceDialogRef = useDialogA11y<HTMLDivElement>(replaceTarget !== null, () =>
    setReplaceTarget(null),
  );

  const readToday = useCallback(async () => {
    // 一个聚合接口拿全：排布、今日条目、日上下文、任务、统计、确认账本。
    const page = await fetchTodayPage(date);
    const todayItems = page.items as TodayItem[];
    const dayContext = page.context as DayContext;
    const allTasks = page.tasks as Task[];
    const ackList = page.acks as AckInfo[];
    const nextItems = todayItems.filter(
      (item) =>
        item.entry.source !== 'routine' ||
        isRoutineTaskActive(item.task, date, dayContext),
    );
    setAcks(new Map(ackList.map((record) => [record.entryId, record])));
    setDoneToday(page.doneToday);
    setItems(nextItems);
    setContext(dayContext);
    setScheduling((page.settings as Settings | null | undefined) ?? null);
    setChildren(groupChildren(allTasks));
    readyRef.current = true;
    setReady(true);
    setRefreshError(null);
    if (errorKindRef.current === 'load') {
      setError(null);
    }
  }, [date]);

  const handleReadFailure = useCallback((reason: unknown) => {
    const message = toUserMessage(reason);
    if (readyRef.current) {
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

  const readAcks = useCallback(async () => {
    const list = await container.ack.list(date);
    setAcks(new Map(list.map((record) => [record.entryId, record])));
  }, [container, date]);

  // 别的地方写了数据（快速记一条等）会 bump version；只在它变化时补一次读，首次挂载不重复读。
  const versionRef = useRef(version);
  // 对话后自动补读：锁占用时按 R-12 跳过本轮。
  useRefreshOnChat(() => { void runRead(readToday).catch(handleReadFailure); });

  useRegisterRefresh(async () => {
    try {
      await readToday();
    } catch (reason: unknown) {
      handleReadFailure(reason);
    }
  });

  // 逾期提示：服务端 24:00 结算过今天是哪些条；同一天点过「知道了」就不再弹。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/overdue?date=${date}`);
        if (!res.ok) return;
        const body = (await res.json()) as {
          date: string;
          countedToday: number;
          tasks: { id: string; title: string; overdueCount: number }[];
        };
        if (cancelled) return;
        if (localStorage.getItem('elastic-reminder.overdue-dismissed') === date) return;
        setOverdue(body);
      } catch {
        // 离线就忽略，首页其他部分照常。
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [date]);

  // 写操作 bump version 后自动补读：锁占用时按 R-12 跳过本轮。
  useEffect(() => {
    if (versionRef.current === version) {
      return;
    }
    versionRef.current = version;
    void withLoading(() => runRead(readToday)).catch(handleReadFailure);
  }, [version, withLoading, runRead, readToday, handleReadFailure]);

  // 首次进入：服务端 /api/page/today 内部已经做完 openDay + 排布，一个来回就够；锁占用时按 R-12 跳过本轮。
  useEffect(() => {
    void withLoading(() => runRead(readToday)).catch(handleReadFailure);
  }, [withLoading, runRead, readToday, handleReadFailure]);

  // 页签切回今日时后台补一次读（锁占用时按 R-12 跳过本轮），界面先用旧数据顶着。
  useEffect(() => {
    function onShown(event: Event): void {
      if ((event as CustomEvent<string>).detail !== 'today') {
        return;
      }
      // 后台补数据不弹遮罩：遮罩只在用户主动操作时要，否则每次切换都闪一下。
      void runRead(readToday).catch(handleReadFailure);
    }
    window.addEventListener('app:tab-shown', onShown);
    return () => window.removeEventListener('app:tab-shown', onShown);
  }, [runRead, readToday, handleReadFailure]);

  // 页面保活后从后台回来（手机切回 App、浏览器页签重新可见）不会自己重读；
  // 到点提醒是服务端在后台落的账，回来时补一次读，别等切页签才看到「确认开始」。
  const lastVisibleRefresh = useRef(0);
  useEffect(() => {
    function refreshWhenVisible(): void {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const nowMs = Date.now();
      // visibilitychange 和 focus 经常前后脚触发，5 秒内只补一次。
      if (nowMs - lastVisibleRefresh.current < 5_000) {
        return;
      }
      lastVisibleRefresh.current = nowMs;
      // 回到前台自动补读：锁占用时按 R-12 跳过本轮。
      void runRead(readToday).catch(handleReadFailure);
    }
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('focus', refreshWhenVisible);
    return () => {
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('focus', refreshWhenVisible);
    };
  }, [runRead, readToday, handleReadFailure]);

  // 页面一直开着时，提醒到点后服务端才写确认账本；这里每 20 秒对一次账本，
  // 「已提醒 n/5」和「确认开始」不用等下一次切页签或重新打开。
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      void runRead(readAcks).catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [runRead, readAcks]);

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (reason: unknown) {
      showActionError(reason);
      return;
    }
    setError(null);
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
  }

  /** 固定项到点提醒：在页面上补一次「确认开始」。 */
  async function confirmStart(entryId: string): Promise<void> {
    try {
      await container.ack.confirm(date, entryId);
    } catch (reason: unknown) {
      showActionError(reason);
      return;
    }
    await runRead(readToday).catch(handleReadFailure);
  }

  /** FR-91：下拉换一条——从库里挑第一条不在今日列表的换进来。 */
  async function quickSwap(entryId: string): Promise<void> {
    await run(async () => {
      const candidates = await container.draw.listCandidates();
      const inToday = new Set(items.map((item) => item.task.id));
      const next = pickReplacement(candidates, inToday);
      if (next === null) {
        setSwapNotice('库里没有可换的任务');
        return;
      }
      await container.today.replaceEntry(date, entryId, next.id);
      setSwapNotice(`已换成「${next.title}」，想自己挑就点「换一条」`);
    });
  }

  async function openReplacePicker(entryId: string): Promise<void> {
    setReplaceTarget(entryId);
    setCandidates(await container.draw.listCandidates());
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(currentTime()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // 时间线上点一块，切回列表并滚到那张卡。
  useEffect(() => {
    if (highlight === null) {
      return;
    }
    const el = document.getElementById(`entry-${highlight}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // 打卡清单的行也用同一个高亮（卡片靠 state 渲染，行直接加类）。
    el?.classList.add('card-highlight');
    const timer = window.setTimeout(() => {
      el?.classList.remove('card-highlight');
      setHighlight(null);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [highlight, view]);

  // 从提醒确认页的深链（?focus=<entryId>）进来：切列表、滚到那条、闪一下，然后清掉参数。
  useEffect(() => {
    if (items.length === 0) {
      return;
    }
    const focus = new URLSearchParams(window.location.search).get('focus');
    if (focus === null) {
      return;
    }
    setView('list');
    setHighlight(focus);
    const url = new URL(window.location.href);
    url.searchParams.delete('focus');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [items]);

  // 小结卡片留一会儿就自己收起来，不挡后续操作。
  useEffect(() => {
    if (summary === null) {
      return;
    }
    const timer = window.setTimeout(() => setSummary(null), 12000);
    return () => window.clearTimeout(timer);
  }, [summary]);

  // 抽取等待：250ms 一次算已过时间，阶段条和进度条靠它推进。
  useEffect(() => {
    if (drawStartedAt === null) {
      return;
    }
    const timer = window.setInterval(() => setDrawElapsed(Date.now() - drawStartedAt), 250);
    return () => window.clearInterval(timer);
  }, [drawStartedAt]);

  const freeSlotLabels =
    context === null
      ? []
      : slotChoices(context.busyBlocks, { settings: scheduling ?? undefined, dayType: context.dayType })
          .filter((choice) => !choice.occupied)
          .map((choice) => choice.label);
  const cycleLabel =
    context === null
      ? ''
      : (CYCLE_OPTIONS.find((option) => option.value === context.cycleOverride)?.label ?? '跟随自然');

  function showDoneNotice(item: TodayItem, canUndo: boolean): void {
    setDoneNotice({
      entryId: item.entry.id,
      title: item.task.title,
      canUndo,
    });
    window.setTimeout(() => setDoneNotice(null), 8000);
  }

  const checkIn = (item: TodayItem): void => {
    void run(async () => {
      await container.today.completeEntry(date, item.entry.id);
      showDoneNotice(item, canUndoCompletion(item.entry.source));
    });
  };

  const requestComplete = (item: TodayItem, progress: number): void => {
    if (progress >= 100) {
      checkIn(item);
      return;
    }
    setConfirmComplete({ item, progress });
  };

  const confirmCompleteNow = (): void => {
    const target = confirmComplete;
    setConfirmComplete(null);
    if (target === null) {
      return;
    }
    void run(async () => {
      await container.taskPool.setProgress(target.item.task.id, 100);
      await container.today.completeEntry(date, target.item.entry.id);
      showDoneNotice(target.item, canUndoCompletion(target.item.entry.source));
    });
  };

  const undoCheckIn = (): void => {
    if (doneNotice === null || !doneNotice.canUndo) {
      return;
    }
    const entryId = doneNotice.entryId;
    setDoneNotice(null);
    void run(() => container.today.revertEntry(date, entryId));
  };

  /** 今日卡片直接拆子任务：成功后重新拉一次，父子进度和子任务清单一起更新。 */
  const addSubtask = async (item: TodayItem, title: string): Promise<boolean> => {
    try {
      await container.taskPool.addSubtask(item.task.id, { title, kind: item.task.kind });
    } catch (reason: unknown) {
      showActionError(reason);
      return false;
    }
    setError(null);
    // 写后由 version effect 经读锁重读一次；失败只显示刷新错误条，不自动重试。
    bump();
    return true;
  };

  const routineItems = items
    .filter((item) => item.entry.source === 'routine')
    .sort((a, b) => {
      // 有固定时段的排前面，没设时间的「今天之内」沉到底。
      const left = a.entry.recommendedSlot?.start ?? '99:99';
      const right = b.entry.recommendedSlot?.start ?? '99:99';
      return left.localeCompare(right);
    });
  const otherItems = items.filter((item) => item.entry.source !== 'routine');

  const timelineEntries: TimelineEntry[] = packPointEntries(items.map((item) => ({
    point: item.entry.source === 'routine',
    id: item.entry.id,
    title: item.task.title,
    slot: item.entry.recommendedSlot,
    tone: item.entry.source === 'routine' ? 'routine' : 'task',
  })));

  const drawButton = (
    <button
      type="button"
      className="btn btn-primary"
      disabled={drawing}
      onClick={() =>
        void run(async () => {
          // AI 问模型在队列外，最长 15 秒；期间给反馈并挡住重复点击。
          // 取消只收卡片、不打断请求，所以可能同时有两个在途；收尾只认自己那一次。
          const token = drawToken.current + 1;
          drawToken.current = token;
          setDrawing(true);
          setDrawStartedAt(Date.now());
          try {
            const result = await container.draw.draw(date);
            setDrawNotice(result.reasons[date] ?? result.reasons.fallback ?? null);
          } finally {
            if (drawToken.current === token) {
              setDrawing(false);
              setDrawStartedAt(null);
              setDrawElapsed(0);
            }
          }
        })
      }
    >
      {drawing ? '抽取中…' : '去库里抽新的'}
    </button>
  );

  // 冲突：仅任务项参与冲突判定，固定项（routine）双向排除。
  const busyBlocks = context?.busyBlocks ?? [];
  // 午休是设置里的隐形忙碌时段：冲突判断、时间线和「挪到空闲」都要绕开。
  const scheduleBusy =
    scheduling === null ? busyBlocks : withLunchBreak(busyBlocks, scheduling);
  const conflictSet = todayConflictIds(
    items.map((item) => ({
      id: item.entry.id,
      slot: item.entry.recommendedSlot,
      source: item.entry.source,
    })),
    scheduleBusy,
  );
  // 已结束的忙碌时段只从列表里收起来；冲突判断和时间线仍用完整的 busyBlocks。
  const visibleBusyBlocks =
    date === localDate()
      ? busyBlocks.filter((block) => minutesOf(block.end) > nowMinute)
      : busyBlocks;
  const hiddenBusyCount = busyBlocks.length - visibleBusyBlocks.length;

  async function moveToFree(item: TodayItem): Promise<void> {
    // 挪动时保留当前时段的长度（用户可能手动改过），没时段再按预估/轻重兜底。
    const current = item.entry.recommendedSlot;
    const currentMinutes = current === null ? 0 : minutesOf(current.end) - minutesOf(current.start);
    const duration =
      currentMinutes > 0
        ? currentMinutes
        : item.task.estimatedMinutes ?? SLOT_DEFAULT_MINUTES[item.task.weight];
    const avoid = [
      ...scheduleBusy.map((block) => ({ start: block.start, end: block.end })),
      ...items
        .filter((other) => other.entry.id !== item.entry.id && other.entry.recommendedSlot !== null)
        .map((other) => other.entry.recommendedSlot as { start: string; end: string }),
    ];
    // 起点不能早于现在：点一下就把事挪到早上已经过去的空档里，等于没挪。
    const range =
      context === null || scheduling === null
        ? undefined
        : effectiveSchedulingRange(
            date,
            schedulingWindow(context.dayType, scheduling),
            new Date(),
          );
    const start = nextFreeStart(duration, avoid, { from: currentTime(), range });
    if (start === null) {
      setErrorKind('action');
      setError('今天剩下的时间排不下了：所有空档都放不下这条');
      return;
    }
    const end = formatMinutes(minutesOf(start) + duration);
    await run(() => container.today.setEntrySlot(date, item.entry.id, { start, end }));
  }

  return (
    <section className="page page-today" data-view={view} aria-busy={!ready && error === null}>
      {/* 首屏还没就绪时骨架自带标题/摘要占位，真头部等有结果再出现，别两套叠着。 */}
      {(ready || error !== null) && (
        <>
          <div className="page-head">
            <div className="page-head-main">
              <h2 className="page-title">今日</h2>
              <p className="page-sub">{chineseDateLabel(date)}</p>
            </div>
            <button type="button" className="btn" onClick={() => setConfirmClose(true)}>
              今日完成
            </button>
          </div>
          <p className="page-meta" ref={pageMetaRef}>
            待办 {items.length} 条 · 今日完成 {doneToday} 条 · 固定项 {fixedCount} 条
          </p>
          <RefreshErrorNotice message={refreshError} afterRef={pageMetaRef} />

          <div className="view-switch" role="group" aria-label="今日视图">
            {(['list', 'timeline'] as TodayView[]).map((option) => (
              <button
                key={option}
                type="button"
                className={view === option ? 'chip chip-on' : 'chip'}
                aria-pressed={view === option}
                onClick={() => {
                  setView(option);
                  saveView(option);
                }}
              >
                {option === 'list' ? '列表' : '时间线'}
              </button>
            ))}
          </div>
        </>
      )}

      {summary !== null && (
        <article className="card card-summary">
          <div className="card-head">
            <span className="badge">今日小结</span>
            <button type="button" className="btn card-summary-close" onClick={() => setSummary(null)}>
              知道了
            </button>
          </div>
          <p className="summary-line">
            抽了 <strong>{summary.drawn}</strong> 条 · 完成 <strong>{summary.completed}</strong> 条
            {summary.returned > 0 ? (
              <>
                {' '}· 带回库里 <strong>{summary.returned}</strong> 条
              </>
            ) : (
              <> · 一条没剩</>
            )}
          </p>
        </article>
      )}

      {overdue !== null && overdue.countedToday > 0 && (
        <p className="notice notice-done">
          有 {overdue.countedToday} 条过了约期{overdue.tasks.length > 0 && (
            <>
              ：{overdue.tasks.map((task, index) => (
                <span key={task.id}>
                  {index > 0 && '、'}
                  {task.title}
                </span>
              ))}
            </>
          )}，已记一次逾期、留在库里；想清掉就改约期或归档。
          <button
            type="button"
            className="btn-link"
            onClick={() => {
              localStorage.setItem('elastic-reminder.overdue-dismissed', date);
              setOverdue(null);
            }}
          >
            知道了
          </button>
        </p>
      )}
      {conflictSet.size > 0 && (
        <div className="notice notice-warn">
          有 {conflictSet.size} 条时间冲突：
          {items
            .filter((item) => conflictSet.has(item.entry.id))
            .map((item) => (
              <button
                key={item.entry.id}
                type="button"
                className="btn-link"
                onClick={() => void moveToFree(item)}
              >
                {item.task.title} 挪到空闲
              </button>
            ))}
        </div>
      )}
      {error !== null && (
        <ErrorPanel
          message={error}
          title={errorKind === 'action' ? '这次操作没成功' : undefined}
          onRetry={() => {
            void withLoading(() => runRead(readToday))
              .then((outcome) => {
                if (outcome === 'done') setError(null);
              })
              .catch(handleReadFailure);
          }}
        />
      )}

      {drawing && <DrawingCard elapsedMs={drawElapsed} onCancel={() => setDrawing(false)} />}

      {!ready && error === null && items.length === 0 && (
        <>
          <p className="sr-only">正在排今天的清单…</p>
          <TodaySkeleton />
        </>
      )}

      {ready && items.length === 0 && (
        <div className="empty-day">
          <svg className="empty-day-icon" viewBox="0 0 56 56" width="56" height="56" aria-hidden="true" fill="none">
            <rect x="9" y="20" width="38" height="26" rx="5" stroke="var(--accent)" strokeWidth="1.4" />
            <path d="M9 33h10l3 5h12l3-5h10" stroke="var(--accent)" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M18 20l4-9h12l4 9" stroke="var(--accent)" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
          <h3 className="empty-title">今天一条没剩</h3>
          <p className="muted">从任务库里挑一条最想做的开始，或者点右下角快速记一条。</p>
          {drawButton}
        </div>
      )}

      <div className="today-layout">
        <div className="today-primary">
          {(ready || error !== null) && context !== null && (
            <details className="day-context">
              <summary>
                <span>{DAY_TYPE_LABEL[context.dayType]}</span>
                <span className="muted">{freeSlotLabels.length > 0 ? `有空 ${freeSlotLabels.join(' ')}` : '今天排满'}</span>
                <span className="muted">· {cycleLabel}</span>
                <span className="day-context-action">调整</span>
              </summary>

              <div className="day-context-body">
                <div className="row">
                  <span className="muted">日类型</span>
                  {(['workday', 'weekend'] as DayType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      className={context.dayType === type ? 'chip chip-on' : 'chip'}
                      onClick={() => void run(() => container.dayContext.setDayType(date, type))}
                    >
                      {DAY_TYPE_LABEL[type]}
                    </button>
                  ))}
                </div>

                <div className="row">
                  <span className="muted">今天哪几个时段有空</span>
                  {slotChoices(context.busyBlocks, { settings: scheduling ?? undefined, dayType: context.dayType }).map((choice) => {
                    const selected = slotSelection === null ? !choice.occupied : slotSelection.has(choice.key);
                    return (
                      <button
                        key={choice.key}
                        type="button"
                        className={selected ? 'chip chip-on' : 'chip'}
                        disabled={choice.occupied}
                        onClick={() =>
                          setSlotSelection((current) => {
                            const next = new Set(
                              current ??
                                slotChoices(context.busyBlocks, {
                                  settings: scheduling ?? undefined,
                                  dayType: context.dayType,
                                })
                                  .filter((item) => !item.occupied)
                                  .map((item) => item.key),
                            );
                            if (next.has(choice.key)) {
                              next.delete(choice.key);
                            } else {
                              next.add(choice.key);
                            }
                            return next;
                          })
                        }
                      >
                        {choice.label}
                        {choice.occupied ? '（已占用）' : ''}
                      </button>
                    );
                  })}
                  {slotSelection !== null && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        void run(async () => {
                          const choices = slotChoices(context.busyBlocks, {
                            settings: scheduling ?? undefined,
                            dayType: context.dayType,
                          });
                          for (const block of unselectedToBusyBlocks(choices, slotSelection)) {
                            await container.dayContext.addBusyBlock(date, block);
                          }
                          setSlotSelection(null);
                        })
                      }
                    >
                      按勾选抽取
                    </button>
                  )}
                </div>

                <div className="row">
                  <span className="muted">周期</span>
                  {CYCLE_OPTIONS.map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      className={context.cycleOverride === option.value ? 'chip chip-on' : 'chip'}
                      onClick={() =>
                        void run(async () => {
                          await container.dayContext.setCycleOverride(date, option.value);
                          await container.routines.materializeForDate(date);
                        })
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </details>
          )}

          {(ready || error !== null) && (
            <div className="chips item-tabs" role="tablist" aria-label="今日分组">
              <button
                type="button"
                role="tab"
                aria-selected={itemTab === 'task'}
                className={itemTab === 'task' ? 'chip chip-on' : 'chip'}
                onClick={() => switchItemTab('task')}
              >
                任务 {otherItems.length}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={itemTab === 'routine'}
                className={itemTab === 'routine' ? 'chip chip-on' : 'chip'}
                onClick={() => switchItemTab('routine')}
              >
                固定项 {routineItems.length}
              </button>
            </div>
          )}

          {itemTab === 'routine' && routineItems.length > 0 && (
            <details className="routine-fold" open>
              <summary>
                固定项 · {routineItems.length} 项待打卡
              </summary>
              <RoutineChecklist
              group
              items={routineItems}
              acks={acks}
              onHaptic={onHaptic}
              onCheck={checkIn}
              onSkip={(item) => void run(() => container.today.skipEntry(date, item.entry.id))}
              onConfirmStart={(entryId) => void confirmStart(entryId)}
              />
            </details>
          )}

          {items.length > 0 &&
            itemTab === 'task' &&
            otherItems.map((item) => (
              <div
                key={item.entry.id}
                id={`entry-${item.entry.id}`}
                className={highlight === item.entry.id ? 'card-slot card-highlight' : 'card-slot'}
              >
                <TodayCard
                  item={item}
                  onHaptic={onHaptic}
                  subtasks={children[item.task.id] ?? []}
                  onComplete={() => checkIn(item)}
                  onRequestComplete={(progress) => requestComplete(item, progress)}
                  onReturn={() => void run(() => container.today.returnToPool(date, item.entry.id))}
                  onReplace={() => void openReplacePicker(item.entry.id)}
                  onQuickSwap={() => void quickSwap(item.entry.id)}
                  // 进度是防抖后台保存：卡片已经乐观更新，再转圈反而像“卡在最后”。失败交给卡片就地提示。
                  onProgress={async (value) => {
                    try {
                      await container.taskPool.setProgress(item.task.id, value);
                      return true;
                    } catch {
                      return false;
                    }
                  }}
                  onToggleSubtask={(subtaskId, done) =>
                    void run(() => container.taskPool.toggleSubtask(subtaskId, done))
                  }
                  onAddSubtask={(title) => addSubtask(item, title)}
                  onRemoveSubtask={(subtaskId) => void run(() => container.taskPool.removeSubtask(subtaskId))}
                  onSkip={() => void run(() => container.today.skipEntry(date, item.entry.id))}
                  onSetSlot={(slot) => void run(() => container.today.setEntrySlot(date, item.entry.id, slot))}
                  ack={acks.get(item.entry.id) ?? null}
                  overdue={isOverdue(item)}
                  onConfirmStart={() => void confirmStart(item.entry.id)}
                />
              </div>
            ))}

          {items.length > 0 && itemTab === 'task' && <div className="row">{drawButton}</div>}
          {doneNotice !== null && (
            <p className="notice">
              {doneNotice.canUndo ? '已打卡' : '已完成'}：{doneNotice.title}
              {doneNotice.canUndo && (
                <button type="button" className="btn btn-xs notice-undo" onClick={undoCheckIn}>
                  撤销
                </button>
              )}
            </p>
          )}
          {drawNotice !== null && <p className="notice">{drawNotice}</p>}
          {swapNotice !== null && <p className="notice">{swapNotice}</p>}

          {(ready || error !== null) && <h3 className="section-title">忙碌时段</h3>}
          {context !== null && visibleBusyBlocks.length === 0 && (
            <p className="muted">
              {hiddenBusyCount > 0 ? '今天剩下的时间没有忙碌时段，抽取不受限' : '今天没有忙碌时段，抽取不受限'}
            </p>
          )}
          {visibleBusyBlocks.map((block) => (
            <div key={block.id} className="row">
              <span>
                {block.start}–{block.end} {block.label}
                {block.note !== '' && <span className="muted">　{block.note}</span>}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => setPendingBusyDelete(block.id)}
              >
                删除
              </button>
            </div>
          ))}

          {(ready || error !== null) && (
            <BusyBlockForm
              onAdd={(block) =>
                void run(async () => {
                  await container.dayContext.addBusyBlock(date, {
                    start: block.start,
                    end: block.end,
                    label: block.label === '' ? '忙碌' : block.label,
                  });
                })
              }
            />
          )}
        </div>

        <aside className="today-rail" aria-label="今日时间线">
          {items.length > 0 && (
            <DayTimeline
              entries={timelineEntries}
              busy={scheduleBusy}
              now={now}
              onMoveEntry={(entryId, start, end) =>
                void run(() => container.today.setEntrySlot(date, entryId, { start, end }))
              }
              onSelect={(entryId) => {
                // 固定项在「固定项」tab、任务在「任务」tab：点时间线要能自动切过去，
                // 否则列表里根本找不到这一条，看起来像“没跳转”。
                const picked = items.find((item) => item.entry.id === entryId);
                switchItemTab(picked?.task.kind === 'routine' ? 'routine' : 'task');
                setView('list');
                saveView('list');
                setHighlight(entryId);
              }}
            />
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClose}
        title="今日完成？"
        message="没做完的任务会带着进度回到任务库，今日列表会清空。"
        details={items
          .filter(
            (item) =>
              item.entry.source !== 'routine' &&
              item.entry.skippedAt === null &&
              item.task.progress < 100,
          )
          .map((item) => `${item.task.title} · ${item.task.progress}%`)}
        confirmLabel="确认收工"
        onConfirm={() => {
          setConfirmClose(false);
          void run(async () => {
            const pending = items.filter(
              (item) => item.entry.source !== 'routine' && item.entry.completedAt === null,
            ).length;
            // 收工前先取当天的抽取与完成数，收工后计划就清了。
            const [todayStats] = await container.stats.weeklyCompletion(date, date);
            await container.dailyFlow.closeDay(date);
            setSummary({
              drawn: todayStats?.drawnCount ?? 0,
              completed: todayStats?.completedCount ?? 0,
              returned: pending,
            });
          });
        }}
        onCancel={() => setConfirmClose(false)}
      />

      <ConfirmDialog
        open={confirmComplete !== null}
        title="进度还没满"
        message={
          confirmComplete === null
            ? ''
            : `「${confirmComplete.item.task.title}」当前进度 ${confirmComplete.progress}%。确定完成吗？完成后进度记为 100%。`
        }
        confirmLabel="确定完成"
        onCancel={() => setConfirmComplete(null)}
        onConfirm={confirmCompleteNow}
      />

      {replaceTarget !== null && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="换一条">
          <div className="sheet" ref={replaceDialogRef} tabIndex={-1}>
            <h3>换成库里的哪一条</h3>
            {candidates.length === 0 && <p className="muted">库里没有可换的任务</p>}
            <ul className="picker">
              {candidates.map((candidate) => (
                <li key={candidate.task.id}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const target = replaceTarget;
                      setReplaceTarget(null);
                      void run(() => container.today.replaceEntry(date, target, candidate.task.id));
                    }}
                  >
                    {candidate.parent !== null
                      ? `${candidate.parent.title} · 第 ${candidate.stepIndex} 步：${candidate.task.title}`
                      : candidate.task.title}
                  </button>
                </li>
              ))}
            </ul>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setReplaceTarget(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingBusyDelete !== null}
        title="删除这段忙碌时段"
        message="删除后这段时间会重新参与排布，之前避开的任务不会被自动挪回来。"
        confirmLabel="删除"
        onCancel={() => setPendingBusyDelete(null)}
        onConfirm={() => {
          const id = pendingBusyDelete;
          setPendingBusyDelete(null);
          if (id !== null) {
            void run(() => container.dayContext.removeBusyBlock(date, id));
          }
        }}
      />
    </section>
  );
}
