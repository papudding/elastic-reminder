import { createHttpClient } from './httpClient';

export type AckStatus = 'pending' | 'confirmed' | 'abandoned';

export interface AckInfo {
  entryId: string;
  date: string;
  taskId: string;
  attempts: number;
  lastSentAt: string | null;
  status: AckStatus;
  confirmedAt: string | null;
  abandonedAt: string | null;
}

export interface AckClient {
  /** 当天各条的确认状态；没有记录表示还没到点提醒过。 */
  list(date: string): Promise<AckInfo[]>;
  /** 在页面上点「确认开始」。 */
  confirm(date: string, entryId: string): Promise<AckInfo>;
}

/** 确认账本在服务端，接口在 /api/ack（不是 /api/repos）。 */
export function createAckClient(
  options: { request?: ReturnType<typeof createHttpClient> } = {},
): AckClient {
  const request = options.request ?? createHttpClient({ baseUrl: '/api' });
  return {
    list: (date) => request<AckInfo[]>(`/ack?date=${encodeURIComponent(date)}`),
    confirm: (date, entryId) =>
      request<AckInfo>('/ack/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, entryId }),
      }),
  };
}
