import { useCallback, useEffect, useState } from 'react';
import type { DrawGranularity, Settings } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { localDate } from '../app/format';

const REVIEW_NODE_OPTIONS = [
  { value: '09:00', label: '09:00 早间抽取' },
  { value: '14:00', label: '14:00 午间回顾' },
  { value: '17:00', label: '17:00 下午回顾' },
  { value: '22:00', label: '22:00 收官' },
];

/** FR-15 / FR-16 / NFR-05：抽取口径、标签比例与回顾节点偏好。 */
export function SettingsPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  const load = useCallback(async () => {
    setSettings(await container.settings.getSettings());
  }, [container]);

  useEffect(() => {
    void load().catch((reason: unknown) => setError(toUserMessage(reason)));
  }, [load, version]);

  async function save(patch: Partial<Settings>): Promise<void> {
    try {
      setSettings(await container.settings.updateSettings(patch));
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

  if (settings === null) {
    return <p className="notice">正在读取设置…</p>;
  }

  return (
    <section className="page">
      <h2 className="page-title">设置</h2>
      <p className="page-description">抽取口径。数据存在本机浏览器里，不需要登录。</p>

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

      {error !== null && <p className="notice notice-error">{error}</p>}
      {saved && error === null && <p className="notice">已保存</p>}

      <h3 className="section-title">回顾节点</h3>
      <p className="muted">到点自动执行：早间抽取，午间 / 下午回收未完成并补抽，收官全部留库。应用打开期间才会触发。</p>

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

      {permission === 'unsupported' && <p className="muted">当前浏览器不支持通知</p>}
      {permission === 'granted' && <p className="muted">浏览器通知已开启</p>}
      {permission === 'denied' && <p className="muted">浏览器拒绝了通知，请在浏览器站点设置里放开</p>}
      {permission === 'default' && (
        <button
          type="button"
          className="btn"
          onClick={() => void Notification.requestPermission().then(setPermission)}
        >
          启用浏览器通知
        </button>
      )}

      <h3 className="section-title">数据导出</h3>
      <p className="muted">把全部任务（含子任务与进度）和每日计划导出成 JSON 文件，数据不锁在本机。</p>
      <button type="button" className="btn" onClick={() => void downloadExport()}>
        导出数据
      </button>
    </section>
  );
}
