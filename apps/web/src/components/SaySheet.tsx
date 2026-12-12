import { useState } from 'react';
import type { TaskIntent } from '@elastic-reminder/domain';
import { toUserMessage } from '@elastic-reminder/domain';
import { useContainer } from '../app/ContainerContext';
import { useRefresh } from '../app/RefreshContext';
import { voiceAvailability, voiceHint } from '../app/voice';

interface SaySheetProps {
  open: boolean;
  onClose: () => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function createRecognizer(): SpeechRecognitionLike | null {
  const scope = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  return Ctor === undefined ? null : new Ctor();
}

const ACTION_LABEL: Record<TaskIntent['action'], string> = {
  create: '新增',
  update: '修改',
  delete: '删除',
};

function describe(intent: TaskIntent): string {
  const parts: string[] = [];
  if (intent.kind === 'routine') {
    parts.push('每日固定项');
  }
  if (intent.cycle === 'daily') {
    parts.push('每天');
  } else if (intent.cycle === 'weekday') {
    parts.push('工作日');
  } else if (intent.cycle === 'weekend') {
    parts.push('周末');
  } else if (intent.cycle === 'weekly') {
    const weekday = intent.cycleWeekday;
    parts.push(weekday === undefined || weekday === null ? '每周' : `每${['周日', '周一', '周二', '周三', '周四', '周五', '周六'][weekday]}`);
  }
  if (intent.weight === 'light') {
    parts.push('轻量');
  } else if (intent.weight === 'heavy') {
    parts.push('硬骨头');
  }
  if (intent.tags !== undefined && intent.tags.length > 0) {
    parts.push(intent.tags.map((tag) => (tag === 'work' ? '工作' : tag === 'personal' ? '个人' : tag)).join('/'));
  }
  if (intent.estimatedMinutes !== undefined && intent.estimatedMinutes !== null) {
    parts.push(`约 ${intent.estimatedMinutes} 分钟`);
  }
  return parts.length === 0 ? '' : `（${parts.join(' · ')}）`;
}

/** FR-75 / FR-94：说一句 → 解析成意图 → 预览确认后才落库；删除必须单独勾选。 */
export function SaySheet({ open, onClose }: SaySheetProps) {
  const container = useContainer();
  const { bump } = useRefresh();
  const [text, setText] = useState('');
  const [intents, setIntents] = useState<TaskIntent[] | null>(null);
  const [confirmedDeletes, setConfirmedDeletes] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const availability = voiceAvailability();
  const hint = voiceHint(availability);

  function startVoice(): void {
    const recognizer = createRecognizer();
    if (recognizer === null) {
      return;
    }
    recognizer.lang = 'zh-CN';
    recognizer.interimResults = false;
    recognizer.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      setText((current) => (current === '' ? transcript : `${current} ${transcript}`));
    };
    recognizer.onerror = () => setListening(false);
    recognizer.onend = () => setListening(false);
    setListening(true);
    recognizer.start();
  }

  async function parse(): Promise<void> {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = await container.naturalLanguage.interpret(text);
      setIntents(result);
      setConfirmedDeletes(new Set());
      if (result.length === 0) {
        setError('没解析出可执行的任务意图，换个说法试试');
      }
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function execute(): Promise<void> {
    if (intents === null) {
      return;
    }
    const pendingDelete = intents.some(
      (intent, index) => intent.action === 'delete' && !confirmedDeletes.has(index),
    );
    if (pendingDelete) {
      setError('删除类指令要先勾选确认');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const affected = await container.naturalLanguage.apply(intents, true);
      setDone(`已执行 ${affected.length} 条`);
      setIntents(null);
      setText('');
      bump();
    } catch (reason: unknown) {
      setError(toUserMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  function toggleDelete(index: number): void {
    setConfirmedDeletes((current) => {
      const next = new Set(current);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="说一句">
      <div className="sheet">
        <h3>说一句</h3>
        <p className="muted">
          例如「帮我加个下班跑步」「把那本厚书从库里删了」。解析结果先给你看，确认后才落库。按星期几的周期暂不支持，会按普通弹性任务添加。
        </p>

        <input
          className="input"
          value={text}
          placeholder="想说什么？"
          aria-label="指令"
          onChange={(event) => setText(event.target.value)}
        />

        {availability === 'ready' ? (
          <button type="button" className="btn" onClick={startVoice}>
            {listening ? '正在听…' : '语音输入'}
          </button>
        ) : (
          <p className="muted">{hint}</p>
        )}

        {error !== null && <p className="notice notice-error">{error}</p>}
        {done !== null && error === null && <p className="notice">{done}</p>}

        {intents === null ? (
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || text.trim() === ''}
              onClick={() => void parse()}
            >
              {busy ? '解析中…' : '解析'}
            </button>
          </div>
        ) : (
          <>
            <ul className="picker">
              {intents.map((intent, index) => (
                <li key={`${intent.action}-${index}`}>
                  {intent.action === 'delete' ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={confirmedDeletes.has(index)}
                        onChange={() => toggleDelete(index)}
                      />
                      <span>删除「{intent.title ?? '未命名任务'}」（连同子任务，不可撤销）</span>
                    </label>
                  ) : (
                    <span>
                      {ACTION_LABEL[intent.action]}「{intent.title ?? '未命名任务'}」{describe(intent)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setIntents(null)}>
                返回
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void execute()}>
                {busy ? '执行中…' : '确认执行'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
