import { navigateTo } from '../app/nav';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminUnauthorized, createAdminClient, ADMIN_KEYS, type AdminLogs, type AdminOverview } from '../data/adminClient';

const LABELS: Record<string, string> = {
  BARK_KEY: 'Bark 设备 key',
  BARK_SERVER: 'Bark 服务地址',
  ELASTIC_REMINDER_PUBLIC_URL: '确认链接前缀（PUBLIC_URL）',
  DEEPSEEK_API_KEY: 'DeepSeek API key',
  ELASTIC_REMINDER_ADMIN_TOKEN: '面板口令（可选）',
};

const client = createAdminClient();

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分钟`;
}

export function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [logs, setLogs] = useState<AdminLogs | null>(null);
  const [autoLogs, setAutoLogs] = useState(false);
  const logRef = useRef<HTMLPreElement | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await client.overview());
      setError('');
    } catch (err) {
      setError(err instanceof AdminUnauthorized ? '需要面板口令' : err instanceof Error ? err.message : '读不到运行状态');
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      setLogs(await client.logs(200));
    } catch (err) {
      setLogs({ available: false, lines: [err instanceof Error ? err.message : '读日志失败'] });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoLogs) return;
    void loadLogs();
    const timer = window.setInterval(() => void loadLogs(), 5000);
    return () => window.clearInterval(timer);
  }, [autoLogs, loadLogs]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  const save = async (): Promise<void> => {
    const patch = Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim() !== ''));
    if (Object.keys(patch).length === 0) {
      setNotice('没有改动');
      return;
    }
    setSaving(true);
    try {
      const result = await client.saveEnv(patch);
      setNotice(`已写入 ${result.saved.join('、')}${result.restartRequired ? '；重启容器后生效' : ''}`);
      setDraft({});
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const restart = async (): Promise<void> => {
    if (!window.confirm('重启容器？大概 3 秒后恢复，期间的请求会失败。')) return;
    setNotice('正在重启…');
    try {
      const result = await client.restart();
      setNotice(result.ok ? '已发出重启，稍等几秒本页会自动恢复' : `没能重启：${result.reason ?? '未知原因'}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '重启失败');
    }
  };

  const [tokenDraft, setTokenDraft] = useState('');
  if (error === '需要面板口令') {
    return (
      <section className="page page-admin">
        <button type="button" className="btn btn-link" onClick={() => navigateTo('settings')}>
        ← 返回设置
      </button>
      <h2 className="page-title">运维</h2>
        <p className="muted">这台服务器设了面板口令（ELASTIC_REMINDER_ADMIN_TOKEN），填一次会记在这个浏览器里。</p>
        <label className="field">
          <span className="field-label">面板口令</span>
          <input
            className="input"
            type="password"
            value={tokenDraft}
            onChange={(event) => setTokenDraft(event.currentTarget.value)}
            placeholder="x-admin-token"
          />
        </label>
        <button
          className="btn btn-primary"
          onClick={() => {
            window.localStorage.setItem('elastic-reminder.admin-token', tokenDraft.trim());
            setError('');
            void load();
          }}
        >
          进入
        </button>
      </section>
    );
  }
  if (error !== '' && overview === null) {
    return (
      <section className="page page-admin">
        <h2 className="page-title">运维</h2>
        <p className="notice">{error}</p>
        <button className="btn" onClick={() => void load()}>重试</button>
      </section>
    );
  }
  if (overview === null) {
    return (
      <section className="page page-admin">
        <h2 className="page-title">运维</h2>
        <p className="muted">正在读运行状态…</p>
      </section>
    );
  }

  return (
    <section className="page page-admin">
      <h2 className="page-title">运维</h2>
      <p className="muted">服务器上的这套服务现在怎么样、日志里有什么、配置改成什么——不用再登服务器。</p>

      <h3 className="section-title">运行状态</h3>
      <div className="admin-grid">
        <div className="admin-stat"><span>版本</span><strong>{overview.version}</strong></div>
        <div className="admin-stat"><span>已运行</span><strong>{formatUptime(overview.uptimeSeconds)}</strong></div>
        <div className="admin-stat"><span>数据库</span><strong>{formatBytes(overview.dbBytes)}</strong></div>
        <div className="admin-stat"><span>任务 / 今日项 / 已完成</span><strong>{overview.counts.tasks} / {overview.counts.entries} / {overview.counts.done}</strong></div>
      </div>
      <p className="muted">
        {overview.container === null
          ? '容器状态读不到（没挂 docker.sock）'
          : `容器 ${overview.container.name} 正在运行，镜像 ${overview.container.image.slice(0, 19)}…`}
      </p>

      <h3 className="section-title">配置（.env）</h3>
      <p className="muted">只显示是否配置过，不回显明文。填新值才覆盖，留空表示不动。改完要重启容器。</p>
      {ADMIN_KEYS.map((key) => {
        const item = overview.env.find((entry) => entry.key === key);
        return (
          <label key={key} className="field">
            <span className="field-label">
              {LABELS[key] ?? key}
              <span className="muted">　{item?.configured === true ? item.preview : '未配置'}</span>
            </span>
            <input
              className="input"
              type="text"
              autoComplete="off"
              placeholder={item?.configured === true ? '已配置，填空表示不改' : '还没配置，填一个'}
              value={draft[key] ?? ''}
              onChange={(event) => setDraft((prev) => ({ ...prev, [key]: event.currentTarget.value }))}
            />
          </label>
        );
      })}
      <div className="row-actions">
        <button className="btn btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存配置'}
        </button>
        <button className="btn" onClick={() => void restart()}>重启容器</button>
      </div>
      {notice !== '' && <p className="notice">{notice}</p>}

      <h3 className="section-title">日志</h3>
      <div className="row-actions">
        <button className="btn" onClick={() => void loadLogs()}>拉取最近 200 行</button>
        <label className="check">
          <input type="checkbox" checked={autoLogs} onChange={(event) => setAutoLogs(event.currentTarget.checked)} />
          每 5 秒刷新
        </label>
      </div>
      {logs !== null && !logs.available && <p className="notice">{logs.lines[0] ?? '日志不可用'}</p>}
      {logs !== null && logs.available && (
        <pre className="admin-log" ref={logRef}>
          {logs.lines.join('\n')}
        </pre>
      )}
    </section>
  );
}
