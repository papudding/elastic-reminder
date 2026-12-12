import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

/** 提醒链接的签名密钥：环境变量优先，否则落到数据目录，重启后链接仍然有效。 */
export function resolveAckSecret(dataDir: string, fromEnv: string | null): string {
  if (fromEnv !== null && fromEnv.length > 0) {
    return fromEnv;
  }
  const file = join(dataDir, 'ack-secret');
  try {
    const existing = readFileSync(file, 'utf8').trim();
    if (existing.length > 0) {
      return existing;
    }
  } catch {
    // 首次运行：下面生成
  }
  const secret = randomBytes(24).toString('hex');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}
