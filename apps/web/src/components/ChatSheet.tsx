import { useEffect, useRef, useState } from 'react';
import { useContainer } from '../app/ContainerContext';
import type { ChatMessage } from '../data/chatClient';
import { useDialogA11y } from '../app/useDialogA11y';

interface ChatSheetProps {
  open: boolean;
  onClose: () => void;
  /** 动作改过数据时通知页面刷新。 */
  onChanged?: () => void;
}

interface Bubble {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  actions?: string[];
  failed?: boolean;
}

const SUGGESTIONS = ['今天还剩什么', '帮我把下班的跑步改成轻量', '再抽一条进来', '这周完成了几条'];

let nextId = 1;

export function ChatSheet({ open, onClose, onChanged }: ChatSheetProps) {
  const container = useContainer();
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useDialogA11y<HTMLElement>(open, onClose);

  useEffect(() => {
    if (!open) {
      return;
    }
    const el = listRef.current;
    if (el !== null) {
      el.scrollTop = el.scrollHeight;
    }
  }, [bubbles, open]);

  if (!open) {
    return null;
  }

  async function send(text: string): Promise<void> {
    const content = text.trim();
    if (content === '' || busy) {
      return;
    }
    const history: ChatMessage[] = bubbles
      .filter((bubble) => bubble.failed !== true)
      .map((bubble) => ({ role: bubble.role, content: bubble.content }));
    const question: Bubble = { id: nextId++, role: 'user', content };
    setBubbles((prev) => [...prev, question]);
    setDraft('');
    setBusy(true);
    try {
      const reply = await container.chat.ask([...history, { role: 'user', content }]);
      setBubbles((prev) => [
        ...prev,
        {
          id: nextId++,
          role: 'assistant',
          content: reply.reply,
          actions: reply.actions.map((action) => action.summary),
        },
      ]);
      if (reply.actions.length > 0) {
        onChanged?.();
      }
    } catch (reason: unknown) {
      setBubbles((prev) => [
        ...prev,
        {
          id: nextId++,
          role: 'assistant',
          content: reason instanceof Error ? reason.message : '没连上服务端，再试一次？',
          failed: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" role="presentation" onClick={onClose}>
      <section
        className="sheet chat-sheet"
        role="dialog"
        aria-label="跟 AI 对话"
        aria-modal="true"
        ref={dialogRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <h3>跟 AI 说</h3>
        <p className="muted chat-hint">直接用大白话说：加任务、改进度、换一条、看今天剩什么。</p>

        <div className="chat-log" ref={listRef}>
          {bubbles.length === 0 && (
            <div className="chat-empty">
              {SUGGESTIONS.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="chip"
                  disabled={busy}
                  onClick={() => void send(text)}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
          {bubbles.map((bubble) => (
            <div key={bubble.id} className={`bubble bubble-${bubble.role}${bubble.failed === true ? ' bubble-failed' : ''}`}>
              <p>{bubble.content}</p>
              {bubble.actions !== undefined && bubble.actions.length > 0 && (
                <ul className="chat-actions">
                  {bubble.actions.map((summary) => (
                    <li key={summary}>✓ {summary}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {busy && (
            <div className="bubble bubble-assistant bubble-thinking">
              <p>想一下…</p>
            </div>
          )}
        </div>

        <form
          className="chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          <input
            className="input"
            aria-label="跟 AI 说什么"
            placeholder="例如：把周报的进度调到 60"
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || draft.trim() === ''}>
            发送
          </button>
        </form>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </section>
    </div>
  );
}
