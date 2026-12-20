import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createContainer, type ServerContainer } from '../src/container.js';
import { overdueRun } from '../src/overdue/overdueRun.js';

const DATE = '2026-12-20';

let container: ServerContainer;
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  container = createContainer(':memory:');
  const app = createApp(container);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe('GET /api/overdue', () => {
  it('只列今天被计过的在库任务，归档任务不计入', async () => {
    const archived = await container.services.taskPool.createTask({
      title: '已经做完的',
      kind: 'flexible',
      dueDate: '2026-12-18',
    });
    const active = await container.services.taskPool.createTask({
      title: '还在库里的',
      kind: 'flexible',
      dueDate: '2026-12-19',
    });
    await overdueRun(container, DATE);
    await container.services.taskPool.archiveTask(archived.id);

    const response = await fetch(`${baseUrl}/api/overdue?date=${DATE}`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      date: DATE,
      countedToday: 1,
      tasks: [{ id: active.id, title: active.title, overdueCount: 1 }],
    });
  });
});
