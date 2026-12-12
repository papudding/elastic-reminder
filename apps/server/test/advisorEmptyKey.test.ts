import { describe, expect, it } from 'vitest';

describe('DEEPSEEK_API_KEY 配了但值为空', () => {
  it('当成没配置，不建顾问，抽取走规则', async () => {
    process.env.DEEPSEEK_API_KEY = '';
    const { config } = await import('../src/config.js');
    expect(config.deepseek.apiKey).toBeNull();

    const { createContainer } = await import('../src/container.js');
    const container = createContainer(':memory:');
    try {
      expect(container.advisor).toBeUndefined();
      expect(container.resolveAdvisor()).toBeUndefined();
    } finally {
      container.db.close();
      delete process.env.DEEPSEEK_API_KEY;
    }
  });
});
