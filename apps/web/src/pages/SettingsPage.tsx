import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { DrawEngine, DrawGranularity, Settings } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { HttpAdvisor, fetchAdvisorStatus } from '../data/httpAdvisor';
import { useContainer } from '../app/ContainerContext';
import { useRefresh, useRegisterRefresh, useTabRead } from '../app/RefreshContext';
import { localDate } from '../app/format';
import {
  readReminderStatus,
  syncReminderSchedule,
  sendTestReminder,
  type ReminderStatus,
} from '../app/reminders';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { RefreshErrorNotice } from '../components/RefreshErrorNotice';
import { navigateTo } from '../app/nav';

const REVIEW_NODE_OPTIONS = [
  { value: '09:00', label: '09:00 早间抽取' },
  { value: '14:00', label: '14:00 午间回顾' },
  { value: '17:00', label: '17:00 下午回顾' },
];

/** 同步时间是 UTC 字符串，界面上按本机时区显示。 */
function clockOf(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function reminderText(status: ReminderStatus): string {
  if (!status.configured) {
    return '服务端没配 BARK_KEY，提醒发不出去。';
  }
  return status.syncedAt === null
    ? 'Bark 已配置，等待同步节点时间（改一次设置或重开应用即可）。'
    : `Bark 已接通，节点时间已同步（${clockOf(status.syncedAt)}），关掉页面也会推送。`;
}

/** FR-15 / FR-16 / NFR-05：抽取口径、标签比例与回顾节点偏好。 */
export function SettingsPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tab, setTab] = useState<'draw' | 'review' | 'ai' | 'data'>('draw');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [reminder, setReminder] = useState<ReminderStatus | null>(null);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [importPending, setImportPending] = useState<unknown>(null);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [pinging, setPinging] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [bias, setBias] = useState<{ ratio: number; samples: number } | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [reminderUnavailable, setReminderUnavailable] = useState(false);
  const [aiUnavailable, setAiUnavailable] = useState(false);
  const descRef = useRef<HTMLParagraphElement | null>(null);
  const runRead = useTabRead();

  const readSettings = useCallback(async () => {
    const [settingsResult, biasResult, reminderResult, advisorResult] = await Promise.allSettled([
      container.settings.getSettings(),
      container.schedule.biasFor(localDate()),
      readReminderStatus(),
      fetchAdvisorStatus(),
    ]);

    // 提醒状态与 AI 配置状态各自独立：设置项/排布校准失败时也照常更新或保留上次值。
    if (reminderResult.status === 'fulfilled') {
      setReminder(reminderResult.value);
      setReminderUnavailable(false);
    } else {
      setReminderUnavailable(true);
    }
    if (advisorResult.status === 'fulfilled') {
      setAiConfigured(advisorResult.value.configured);
      setAiUnavailable(false);
    } else {
      setAiUnavailable(true);
    }

    // 设置项与排布校准原子：两者都成功才一起替换，否则都保留旧值并计为刷新失败。
    if (settingsResult.status === 'rejected') {
      throw settingsResult.reason;
    }
    if (biasResult.status === 'rejected') {
      throw biasResult.reason;
    }
    setSettings(settingsResult.value);
    setBias(biasResult.value);
    setRefreshError(null);
  }, [container]);

  // 首次进入与写操作 bump version 后自动补读：锁占用时按 R-12 跳过本轮。
  useEffect(() => {
    void runRead(readSettings).catch((reason: unknown) => setRefreshError(toUserMessage(reason)));
  }, [runRead, readSettings, version]);

  useRegisterRefresh(async () => {
    try {
      await readSettings();
    } catch (reason: unknown) {
      setRefreshError(toUserMessage(reason));
    }
  });

  async function save(patch: Partial<Settings>): Promise<void> {
    try {
      const next = await container.settings.updateSettings(patch);
      setSettings(next);
      // 节点时间一改就同步给服务端，否则关着页面时推的还是旧时间。
      void syncReminderSchedule(next).catch(() => undefined);
      setError(null);
      setSaved(true);
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  async function downloadExport(): Promise<void> {
    try {
      const bundle = await container.exportService.exportAll();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `elastic-reminder-${localDate()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setError(null);
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    }
  }

  async function pickImportFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) {
      return;
    }
    try {
      setImportPending(JSON.parse(await file.text()));
      setImportMessage(null);
      setError(null);
    } catch {
      setError('导入文件不是合法的 JSON');
    }
  }

  async function confirmImport(): Promise<void> {
    try {
      const result = await container.importService.importBundle(importPending);
      setImportMessage(
        `已导入 ${result.tasks} 条任务、${result.dayPlans} 天计划、${result.dayContexts} 天日上下文` +
          (result.settings ? '，并覆盖了设置' : ''),
      );
      setError(null);
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    } finally {
      setImportPending(null);
    }
  }

  if (settings === null && refreshError === null) {
    return <p className="notice">正在读取设置…</p>;
  }

  return (
    <section className="page page-settings">
      <h2 className="page-title">设置</h2>
      <p className="page-description" ref={descRef}>抽取口径。数据存在本机浏览器里，不需要登录。</p>
      <RefreshErrorNotice message={refreshError} afterRef={descRef} />

      {settings !== null && (
      <div className="settings-layout">
        <div className="settings-nav">
            <div className="chips item-tabs" role="tablist" aria-label="设置分组">
        {(
          [
            ['draw', '抽取'],
            ['review', '回顾'],
            ['ai', 'AI 与运维'],
            ['data', '数据'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'chip chip-on' : 'chip'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
        </div>

        <div className="settings-body">
      {tab === 'draw' && (
      <>
<label className="field">
        <span>抽取粒度</span>
        <select
          className="input"
          value={settings.drawGranularity}
          onChange={(event) => void save({ drawGranularity: event.target.value as DrawGranularity })}
        >
          <option value="parent">啃大块（按主任务）</option>
          <option value="subtask">清小件（按子任务）</option>
        </select>
      </label>

      <label className="field">
        <span>每天抽几条（下限）</span>
        <input
          className="input"
          type="number"
          min={1}
          max={5}
          value={settings.drawCountMin}
          onChange={(event) => void save({ drawCountMin: Number(event.target.value) })}
        />
      </label>

      <label className="field">
        <span>每天最多几条（上限）</span>
        <input
          className="input"
          type="number"
          min={1}
          max={5}
          value={settings.drawCountMax}
          onChange={(event) => void save({ drawCountMax: Number(event.target.value) })}
        />
      </label>

      <h3 className="section-title">标签比例</h3>
      <p className="muted">抽取时按日类型分配工作 / 个人任务的名额，剩余名额给其他任务。</p>

      <label className="field">
        <span>上班日工作类占比（%）</span>
        <input
          className="input"
          type="number"
          min={0}
          max={100}
          value={Math.round(settings.workdayTagRatio.work * 100)}
          onChange={(event) => {
            const work = Number(event.target.value) / 100;
            void save({ workdayTagRatio: { work, personal: 1 - work } });
          }}
        />
      </label>

      <label className="field">
        <span>周末工作类占比（%）</span>
        <input
          className="input"
          type="number"
          min={0}
          max={100}
          value={Math.round(settings.weekendTagRatio.work * 100)}
          onChange={(event) => {
            const work = Number(event.target.value) / 100;
            void save({ weekendTagRatio: { work, personal: 1 - work } });
          }}
        />
      </label>

      <h3 className="section-title">排布窗口</h3>
      <p className="muted">排任务和抽取都按这套窗口走：起点之前、终点之后、午休之间不安排。</p>

      <label className="field">
        <span>工作日起点</span>
        <input
          className="input input-slot-time"
          type="time"
          value={settings.windowStartWorkday}
          onChange={(event) => void save({ windowStartWorkday: event.target.value })}
        />
      </label>

      <label className="field">
        <span>工作日终点</span>
        <input
          className="input input-slot-time"
          type="time"
          value={settings.windowEndWorkday}
          onChange={(event) => void save({ windowEndWorkday: event.target.value })}
        />
      </label>

      <label className="field">
        <span>周末起点</span>
        <input
          className="input input-slot-time"
          type="time"
          value={settings.windowStartWeekend}
          onChange={(event) => void save({ windowStartWeekend: event.target.value })}
        />
      </label>

      <label className="field">
        <span>周末终点</span>
        <input
          className="input input-slot-time"
          type="time"
          value={settings.windowEndWeekend}
          onChange={(event) => void save({ windowEndWeekend: event.target.value })}
        />
      </label>

      <div className="field-pair">
        <label className="field">
          <span>午休开始</span>
          <input
            className="input input-slot-time"
            type="time"
            value={settings.lunchStart}
            onChange={(event) => void save({ lunchStart: event.target.value })}
          />
        </label>
        <label className="field">
          <span>午休结束</span>
          <input
            className="input input-slot-time"
            type="time"
            value={settings.lunchEnd}
            onChange={(event) => void save({ lunchEnd: event.target.value })}
          />
        </label>
      </div>

      {error !== null && <p className="notice notice-error">{error}</p>}
      {saved && error === null && <p className="notice">已保存</p>}

      <label className="field">
        <span>固定项隐藏几次后提示降级</span>
        <input
          className="input"
          type="number"
          min={1}
          max={30}
          value={settings.skipSuggestThreshold}
          onChange={(event) => void save({ skipSuggestThreshold: Number(event.target.value) })}
        />
      </label>

            <h3 className="section-title">排布校准（FR-73）</h3>
      <p className="muted">
        {bias === null || bias.samples < 3
          ? `还没学出来：近 14 天只有 ${bias?.samples ?? 0} 条时长改动，少于 3 条就沿用 15 / 30 / 60 分钟的档位。`
          : `按近 14 天的 ${bias.samples} 条时长改动校准：默认档位 ×${bias.ratio}。自己填过预估分钟数的任务不受影响。`}
      </p>

      </>
      )}

      {tab === 'review' && (
      <>
<h3 className="section-title">回顾节点</h3>
      <p className="muted">
        到点自动执行：09:00 开清单并抽取，14:00 / 17:00 回收已到点的弹性任务并补抽，
        还没到点的任务保留；收官时间到点后全部留库、没打卡的固定项收起。
        服务端每 30 秒检查一次，页面关着也照常跑。
      </p>

      <label className="row">
        <input
          type="checkbox"
          checked={settings.notificationsEnabled}
          onChange={(event) => void save({ notificationsEnabled: event.target.checked })}
        />
        <span>节点轻通知</span>
      </label>

      <div className="row">
        {REVIEW_NODE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={settings.reviewNodes.includes(option.value) ? 'chip chip-on' : 'chip'}
            onClick={() => {
              const current = settings.reviewNodes;
              const next = current.includes(option.value)
                ? current.filter((node) => node !== option.value)
                : [...current, option.value].sort();
              void save({ reviewNodes: next });
            }}
          >
            {option.label}
          </button>
        ))}
      </div>

      <label className="field">
        <span>收官时间</span>
        <input
          className="input input-slot-time"
          type="time"
          value={settings.closingTime}
          onChange={(event) => void save({ closingTime: event.target.value })}
        />
      </label>
      <p className="muted">
        要晚于最后一个回顾节点。默认 22:00；想留到更晚就改成 23:59，到点才收起没打卡的固定项。
      </p>

      <h3 className="section-title">任务开始提醒</h3>
      <p className="muted">
        弹性任务按今日实际排的时段提前推一条 Bark；固定项仍走上面的到点确认提醒。
      </p>
      <label className="field">
        <span>任务开始前提醒</span>
        <select
          className="input"
          value={settings.taskRemindMinutes === null ? '' : String(settings.taskRemindMinutes)}
          onChange={(event) => {
            const value = event.target.value;
            void save({ taskRemindMinutes: value === '' ? null : Number(value) });
          }}
        >
          <option value="">不提醒</option>
          <option value="0">到点提醒</option>
          <option value="5">提前 5 分钟</option>
          <option value="10">提前 10 分钟</option>
          <option value="30">提前 30 分钟</option>
        </select>
      </label>

      {reminderUnavailable ? (
        <>
          <p className="muted">连不上服务端：提醒状态读不到。</p>
          {reminder !== null && <p className="muted">{`上次读到：${reminderText(reminder)}`}</p>}
        </>
      ) : (
        <p className="muted">
          {reminder === null ? '连不上服务端：提醒状态读不到。' : reminderText(reminder)}
        </p>
      )}
      <button
        type="button"
        className="btn"
        disabled={reminder?.configured !== true || testing}
        onClick={() => {
          setTesting(true);
          setReminderMessage(null);
          void sendTestReminder()
            .then(() => setReminderMessage('已发一条测试通知，看看手机'))
            .catch((reason: unknown) => setReminderMessage(toUserMessage(reason)))
            .finally(() => setTesting(false));
        }}
      >
        {testing ? '发送中…' : '发一条测试通知'}
      </button>
      {reminderMessage !== null && <p className="muted">{reminderMessage}</p>}

            </>
      )}

      {tab === 'ai' && (
      <>
<h3 className="section-title">AI 抽取（FR-17 / FR-70）</h3>
      <p className="muted">
        开启后，服务端拿候选任务的标题、标签、预估耗时与进度去问 DeepSeek 给出推荐；
        AI 不可用或离线时自动退回基础规则。
      </p>

      <label className="field">
        <span>抽取引擎</span>
        <select
          className="input"
          value={settings.drawEngine}
          onChange={(event) => void save({ drawEngine: event.target.value as DrawEngine })}
        >
          <option value="rule">基础规则</option>
          <option value="ai">AI 推荐</option>
        </select>
      </label>

      <p className="muted">
        页面和服务端同源，不用再填地址和 token。DeepSeek 的 key 只放服务端：在服务器 `.env` 里配
        `DEEPSEEK_API_KEY` 后重启即可。
      </p>
      {aiUnavailable && <p className="muted">连不上服务端：AI 配置状态读不到。</p>}
      {aiUnavailable ? (
        aiConfigured !== null && (
          <p className="muted">
            {`上次读到：${aiConfigured ? '服务端已配置 `DEEPSEEK_API_KEY`。' : '服务端还没配 `DEEPSEEK_API_KEY`，选「AI 推荐」也会退回基础规则。'}`}
          </p>
        )
      ) : (
        aiConfigured === false && (
          <p className="muted">服务端还没配 `DEEPSEEK_API_KEY`，选「AI 推荐」也会退回基础规则。</p>
        )
      )}
      <button
        type="button"
        className="btn"
        disabled={pinging}
        onClick={() =>
          void (async () => {
            setPinging(true);
            setPingResult(null);
            try {
              const advisor = new HttpAdvisor();
              await advisor.ping();
              setPingResult('AI 服务可用');
              setError(null);
            } catch (reason: unknown) {
              setPingResult(`连不上：${toUserMessage(reason)}`);
            } finally {
              setPinging(false);
            }
          })()
        }
      >
        {pinging ? '测试中…' : '测试连接'}
      </button>
      {pingResult !== null && (
        <p className={pingResult === 'AI 服务可用' ? 'notice' : 'notice notice-error'}>{pingResult}</p>
      )}

      <h3 className="section-title">运维</h3>
      <p className="muted">看运行状态、改 .env、拉日志、重启容器——不用再登服务器。</p>
      <div className="card-actions">
        <button type="button" className="btn" onClick={() => navigateTo('admin')}>
          打开运维面板
        </button>
      </div>

            </>
      )}

      {tab === 'data' && (
      <>
<h3 className="section-title">数据导出</h3>
      <p className="muted">把全部任务（含子任务与进度）和每日计划导出成 JSON 文件，数据不锁在本机。</p>
      <button type="button" className="btn" onClick={() => void downloadExport()}>
        导出数据
      </button>

      <h3 className="section-title">数据导入</h3>
      <p className="muted">把导出的 JSON 导回来。同 id 的任务与计划条目会被覆盖，本机其余数据保留。</p>
      <label className="field">
        <span>选择导出文件</span>
        <input
          className="input"
          type="file"
          accept="application/json,.json"
          onChange={(event) => void pickImportFile(event)}
        />
      </label>
      {importMessage !== null && <p className="notice">{importMessage}</p>}

      <ConfirmDialog
        open={importPending !== null}
        title="导入数据？"
        message="同 id 的任务与计划条目会被覆盖，本机其余数据保留。"
        confirmLabel="导入"
        onCancel={() => setImportPending(null)}
        onConfirm={() => void confirmImport()}
      />
      </>
      )}
        </div>
      </div>
      )}
    </section>
  );
}
