import { describe, expect, it } from 'vitest';
import { createTabLockCoordinator, scrollCompensation } from '../src/app/refreshLock';

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('滚动补偿纯函数 scrollCompensation（TC-66）', () => {
  it('插入提示条把下方内容推下且插入点已在视口上方：返回正值（向下滚回原位）', () => {
    expect(scrollCompensation({ scrollY: 420, beforeTop: -60, afterTop: -20, inserted: true })).toBe(40);
  });

  it('移除提示条内容回弹且插入点仍在视口上方：返回负值（向上滚回原位）', () => {
    expect(scrollCompensation({ scrollY: 420, beforeTop: -20, afterTop: -60, inserted: false })).toBe(-40);
  });

  it('提示条已粘住（scrollY > 0 且无提示条状态下插入点在上方）：按锚点差值补偿', () => {
    expect(scrollCompensation({ scrollY: 800, beforeTop: -320, afterTop: -286, inserted: true })).toBe(34);
  });

  it('插入点在视口内或下方（restingTop >= 0）：不滚动', () => {
    expect(scrollCompensation({ scrollY: 120, beforeTop: 80, afterTop: 120, inserted: true })).toBe(0);
    expect(scrollCompensation({ scrollY: 120, beforeTop: 120, afterTop: 80, inserted: false })).toBe(0);
  });

  it('scrollY 为 0：不补偿', () => {
    expect(scrollCompensation({ scrollY: 0, beforeTop: -60, afterTop: -20, inserted: true })).toBe(0);
  });

  it('|delta| <= 1：视为浏览器已自动锚定或高度未变，不再滚动', () => {
    expect(scrollCompensation({ scrollY: 420, beforeTop: -60, afterTop: -59.5, inserted: true })).toBe(0);
    expect(scrollCompensation({ scrollY: 420, beforeTop: -60, afterTop: -60, inserted: false })).toBe(0);
  });
});

describe('参数变更读取（runLatest）：锁被占用时补跑最新参数', () => {
  it('锁空闲时立即执行并返回 done', async () => {
    const coordinator = createTabLockCoordinator();
    let calls = 0;
    expect(
      await coordinator.runLatest('schedule', async () => {
        calls += 1;
      }),
    ).toBe('done');
    expect(calls).toBe(1);
    expect(coordinator.isBusy('schedule')).toBe(false);
  });

  it('读取在途时登记待补读：前一轮结束后补跑，同一时刻只有一轮读取', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const order: string[] = [];
    let active = 0;
    let maxActive = 0;
    const inFlight = coordinator.runRead('schedule', async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      order.push('旧');
      await gate.promise;
      active -= 1;
    });
    let queuedSettled = false;
    const queued = coordinator
      .runLatest('schedule', async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        order.push('新');
        active -= 1;
      })
      .then((outcome) => {
        queuedSettled = true;
        return outcome;
      });
    // 待补读不会在当前读取结束前启动。
    expect(order).toEqual(['旧']);
    expect(queuedSettled).toBe(false);
    expect(coordinator.isBusy('schedule')).toBe(true);
    gate.resolve();
    expect(await inFlight).toBe('done');
    expect(await queued).toBe('done');
    expect(order).toEqual(['旧', '新']);
    expect(maxActive).toBe(1);
    expect(coordinator.isBusy('schedule')).toBe(false);
  });

  it('连续多次参数变更只保留最新一次：被取代的待补读以 skipped 结算且不执行', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const order: string[] = [];
    const inFlight = coordinator.runRead('schedule', async () => {
      await gate.promise;
      order.push('首轮');
    });
    const firstQueued = coordinator.runLatest('schedule', async () => {
      order.push('明天');
    });
    const secondQueued = coordinator.runLatest('schedule', async () => {
      order.push('后天');
    });
    expect(await firstQueued).toBe('skipped');
    gate.resolve();
    expect(await inFlight).toBe('done');
    expect(await secondQueued).toBe('done');
    expect(order).toEqual(['首轮', '后天']);
  });

  it('待补读失败会拒绝自己的 Promise，锁释放后可再次读取', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const inFlight = coordinator.runRead('stats', async () => {
      await gate.promise;
    });
    const queued = coordinator.runLatest('stats', async () => {
      throw new Error('新范围读取失败');
    });
    gate.resolve();
    expect(await inFlight).toBe('done');
    await expect(queued).rejects.toThrow('新范围读取失败');
    expect(coordinator.isBusy('stats')).toBe(false);
    let again = 0;
    expect(
      await coordinator.runRead('stats', async () => {
        again += 1;
      }),
    ).toBe('done');
    expect(again).toBe(1);
  });

  it('当前读取失败也仍补跑待补读，最新参数读取不丢', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    let queuedCalls = 0;
    const inFlight = coordinator.runRead('schedule', async () => {
      await gate.promise;
      throw new Error('旧日期失败');
    });
    const queued = coordinator.runLatest('schedule', async () => {
      queuedCalls += 1;
    });
    gate.resolve();
    await expect(inFlight).rejects.toThrow('旧日期失败');
    expect(await queued).toBe('done');
    expect(queuedCalls).toBe(1);
    expect(coordinator.isBusy('schedule')).toBe(false);
  });

  it('手动刷新在途时自动 runRead 仍跳过，但参数变更 runLatest 排队到本轮结束后执行', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const order: string[] = [];
    coordinator.registerHandler('stats', async () => {
      await gate.promise;
      order.push('手动刷新');
    });
    const manual = coordinator.requestRefresh('stats');
    expect(
      await coordinator.runRead('stats', async () => {
        order.push('自动读取');
      }),
    ).toBe('skipped');
    const queued = coordinator.runLatest('stats', async () => {
      order.push('切换范围');
    });
    expect(order).toEqual([]);
    gate.resolve();
    expect(await manual).toBe('done');
    expect(await queued).toBe('done');
    expect(order).toEqual(['手动刷新', '切换范围']);
    expect(coordinator.isBusy('stats')).toBe(false);
  });

  it('不同页签的待补读互不阻塞', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const order: string[] = [];
    const schedule = coordinator.runRead('schedule', async () => {
      await gate.promise;
      order.push('日程首轮');
    });
    const pending = coordinator.runLatest('schedule', async () => {
      order.push('日程补读');
    });
    let statsDone = false;
    expect(
      await coordinator.runLatest('stats', async () => {
        statsDone = true;
      }),
    ).toBe('done');
    expect(statsDone).toBe(true);
    gate.resolve();
    expect(await schedule).toBe('done');
    expect(await pending).toBe('done');
    expect(order).toEqual(['日程首轮', '日程补读']);
  });

  it('旧参数读取在途失败且已有新参数待补读：旧失败按 skipped 结算，新参数成功落地', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const order: string[] = [];
    const oldRead = coordinator.runLatest('schedule', async () => {
      await gate.promise;
      order.push('旧日期失败');
      throw new Error('旧日期 HTTP 500');
    });
    const newRead = coordinator.runLatest('schedule', async () => {
      order.push('新日期成功');
    });
    gate.resolve();
    expect(await oldRead).toBe('skipped');
    expect(await newRead).toBe('done');
    expect(order).toEqual(['旧日期失败', '新日期成功']);
    expect(coordinator.isBusy('schedule')).toBe(false);
  });

  it('旧参数读取在途失败且新参数待补读也失败：只有新参数失败拒绝，旧失败不写回', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    const oldRead = coordinator.runLatest('stats', async () => {
      await gate.promise;
      throw new Error('旧范围 HTTP 500');
    });
    const newRead = coordinator.runLatest('stats', async () => {
      throw new Error('新范围 HTTP 503');
    });
    gate.resolve();
    expect(await oldRead).toBe('skipped');
    await expect(newRead).rejects.toThrow('新范围 HTTP 503');
    expect(coordinator.isBusy('stats')).toBe(false);
  });

  it('待补读补跑期间再次切参数且自身失败：被取代的失败按 skipped 结算，最新参数继续补跑', async () => {
    const coordinator = createTabLockCoordinator();
    const firstGate = deferred();
    const secondGate = deferred();
    const order: string[] = [];
    let signalSecondStarted!: () => void;
    const secondStarted = new Promise<void>((resolve) => {
      signalSecondStarted = resolve;
    });
    const first = coordinator.runRead('stats', async () => {
      await firstGate.promise;
      order.push('首轮结束');
    });
    const second = coordinator.runLatest('stats', async () => {
      signalSecondStarted();
      await secondGate.promise;
      throw new Error('中间范围失败');
    });
    // 提前挂上拒绝处理，避免断言前出现未处理拒绝；正常修复后它以 skipped 兑现。
    const secondResult = second.then(
      (outcome) => outcome,
      (reason: unknown) => reason,
    );
    firstGate.resolve();
    await secondStarted;
    const third = coordinator.runLatest('stats', async () => {
      order.push('最新范围成功');
    });
    secondGate.resolve();
    expect(await first).toBe('done');
    expect(await secondResult).toBe('skipped');
    expect(await third).toBe('done');
    expect(order).toEqual(['首轮结束', '最新范围成功']);
    expect(coordinator.isBusy('stats')).toBe(false);
  });

  it('没有新参数待补读时当前参数读取失败仍拒绝自身 Promise', async () => {
    const coordinator = createTabLockCoordinator();
    await expect(
      coordinator.runLatest('schedule', async () => {
        throw new Error('当前日期失败');
      }),
    ).rejects.toThrow('当前日期失败');
    expect(coordinator.isBusy('schedule')).toBe(false);
  });
});

describe('页签读锁协调器（TC-69）', () => {
  it('同一 tick 两次获取只成功一次，第二次直接跳过', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    let reads = 0;
    const first = coordinator.runRead('today', async () => {
      reads += 1;
      await gate.promise;
    });
    const second = await coordinator.runRead('today', async () => {
      reads += 1;
    });
    expect(second).toBe('skipped');
    expect(coordinator.isBusy('today')).toBe(true);
    expect(reads).toBe(1);
    gate.resolve();
    expect(await first).toBe('done');
  });

  it('自动读取在途时手动刷新被忽略，释放后可再取', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    let refreshCalls = 0;
    coordinator.registerHandler('pool', async () => {
      refreshCalls += 1;
    });
    const auto = coordinator.runRead('pool', async () => {
      await gate.promise;
    });
    expect(await coordinator.requestRefresh('pool')).toBe('skipped');
    expect(refreshCalls).toBe(0);
    gate.resolve();
    await auto;
    expect(coordinator.isBusy('pool')).toBe(false);
    expect(await coordinator.requestRefresh('pool')).toBe('done');
    expect(refreshCalls).toBe(1);
  });

  it('手动刷新在途时自动读取跳过本轮', async () => {
    const coordinator = createTabLockCoordinator();
    const gate = deferred();
    let refreshDone = false;
    coordinator.registerHandler('stats', async () => {
      await gate.promise;
      refreshDone = true;
    });
    const manual = coordinator.requestRefresh('stats');
    let readCalls = 0;
    expect(
      await coordinator.runRead('stats', async () => {
        readCalls += 1;
      }),
    ).toBe('skipped');
    expect(readCalls).toBe(0);
    gate.resolve();
    expect(await manual).toBe('done');
    expect(refreshDone).toBe(true);
  });

  it('调用最新登记的刷新处理器', async () => {
    const coordinator = createTabLockCoordinator();
    const calls: string[] = [];
    coordinator.registerHandler('routines', () => {
      calls.push('旧');
    });
    coordinator.registerHandler('routines', () => {
      calls.push('新');
    });
    await coordinator.requestRefresh('routines');
    expect(calls).toEqual(['新']);
  });

  it('刷新处理器内部再次上锁会被跳过（处理器不得重复上锁）', async () => {
    const coordinator = createTabLockCoordinator();
    let nestedRead = false;
    coordinator.registerHandler('schedule', async () => {
      const nested = await coordinator.runRead('schedule', async () => {
        nestedRead = true;
      });
      expect(nested).toBe('skipped');
    });
    expect(await coordinator.requestRefresh('schedule')).toBe('done');
    expect(nestedRead).toBe(false);
  });

  it('不同页签互不阻塞，忙碌变化向订阅者广播', async () => {
    const coordinator = createTabLockCoordinator();
    const snapshots: boolean[] = [];
    const unsubscribe = coordinator.subscribe(() => snapshots.push(coordinator.isBusy('today')));
    const gate = deferred();
    const pending = coordinator.runRead('today', async () => {
      await gate.promise;
    });
    expect(coordinator.isBusy('today')).toBe(true);
    expect(coordinator.isBusy('admin')).toBe(false);
    let adminRead = false;
    expect(
      await coordinator.runRead('admin', async () => {
        adminRead = true;
      }),
    ).toBe('done');
    expect(adminRead).toBe(true);
    gate.resolve();
    await pending;
    expect(coordinator.isBusy('today')).toBe(false);
    unsubscribe();
    expect(snapshots[0]).toBe(true);
    expect(snapshots.at(-1)).toBe(false);
  });
});
