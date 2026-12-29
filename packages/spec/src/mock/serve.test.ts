import { Server } from 'node:net';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadSpec } from '../spec/load.js';
import { PUBLIC_SOURCE } from '../spec/paths.js';
import { startMock } from './serve.js';
import type { RunningMock } from './serve.js';

const spec = loadSpec(PUBLIC_SOURCE());
const running: RunningMock[] = [];
async function start(options?: Parameters<typeof startMock>[0]): Promise<RunningMock> {
  const mock = await startMock({ spec, ...options });
  running.push(mock);
  return mock;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(running.splice(0).map((mock) => mock.stop()));
});

const portOf = (mock: RunningMock): number => Number(new URL(mock.baseUrl).port);

describe('startMock', () => {
  it('takes its free port once and keeps it, so nothing else can take it during start-up', async () => {
    const listen = vi.spyOn(Server.prototype, 'listen');
    const mock = await start();
    expect(listen).toHaveBeenCalledTimes(1);
    expect(mock.config.audience).toBe(mock.baseUrl);
    expect((await fetch(`${mock.baseUrl}/v1/capabilities`)).status).toBeLessThan(500);
  });

  it('gives mocks started together a port each', async () => {
    const mocks = await Promise.all(Array.from({ length: 8 }, () => start()));
    expect(new Set(mocks.map(portOf)).size).toBe(8);
  });

  it('keeps the audience it is given', async () => {
    const mock = await start({ audience: 'https://api.mock.test' });
    expect(mock.config.audience).toBe('https://api.mock.test');
  });

  it('rejects when the port asked for is taken, instead of never settling', async () => {
    const port = portOf(await start());
    await expect(start({ port })).rejects.toMatchObject({ code: 'EADDRINUSE', port });
  });

  it('lets go of the port when the mock cannot be created', async () => {
    const listen = vi.spyOn(Server.prototype, 'listen');
    const failure = new Error('no such document');
    const unreadable = new Proxy(
      {},
      {
        get: () => {
          throw failure;
        },
        ownKeys: () => {
          throw failure;
        },
      }
    );
    await expect(start({ spec: unreadable })).rejects.toBe(failure);
    const server = listen.mock.contexts[0] as Server | undefined;
    expect(server?.listening ?? false).toBe(false);
    expect((server?.address() ?? null) as AddressInfo | null).toBeNull();
  });
});
