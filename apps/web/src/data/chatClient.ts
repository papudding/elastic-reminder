export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatActionSummary {
  name: string;
  summary: string;
}

export interface ChatReply {
  reply: string;
  actions: ChatActionSummary[];
}

export interface ChatClient {
  /** 发一轮对话，服务端会直接执行动作。 */
  ask(messages: ChatMessage[]): Promise<ChatReply>;
}

export const CHAT_TIMEOUT_MS = 50_000;

export function createChatClient(fetchImpl: typeof fetch = (...args) => fetch(...args)): ChatClient {
  return {
    async ask(messages) {
      const response = await fetchImpl('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages }),
        signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `对话失败（${response.status}）`);
      }

      return (await response.json()) as ChatReply;
    },
  };
}
