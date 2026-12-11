import { homedir } from 'node:os';
import { join } from 'node:path';

const dataDir = process.env.ELASTIC_REMINDER_DATA_DIR ?? join(homedir(), '.elastic-reminder');

export const config = {
  port: Number(process.env.PORT ?? 8787),
  dataDir,
  dbPath: process.env.ELASTIC_REMINDER_DB ?? join(dataDir, 'elastic-reminder.db'),
  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY ?? null,
    model: process.env.DEEPSEEK_MODEL ?? 'deepseek-flash',
    baseURL: process.env.DEEPSEEK_BASE_URL ?? null,
  },
};
