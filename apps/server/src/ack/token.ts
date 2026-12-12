import { createHmac, timingSafeEqual } from 'node:crypto';

/** 提醒链接里的签名：只对「日期 + 条目」签名，链接泄露也改不了别的条目。 */
export function ackToken(secret: string, date: string, entryId: string): string {
  return createHmac('sha256', secret).update(`${date}|${entryId}`).digest('hex').slice(0, 32);
}

export function verifyAckToken(
  secret: string,
  date: string,
  entryId: string,
  token: string,
): boolean {
  const expected = ackToken(secret, date, entryId);
  if (token.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
