import { useCallback, useEffect, useState } from 'react';
import type { DrawGranularity, Settings } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';

/** FR-15：抽取粒度与条数偏好。 */
export function SettingsPage() {
  const container = useContainer();
  const { version, bump } = useRefresh();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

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
      <p className="muted">{settings.reviewNodes.join(' / ')}（通知为 P1，当前仅记录）</p>
    </section>
  );
}
