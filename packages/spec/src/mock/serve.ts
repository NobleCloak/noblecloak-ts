/** Serving the mock over HTTP. Works under Bun and Node. */
import type { AddressInfo } from 'node:net';

import { serve } from '@hono/node-server';

import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';

export interface RunningMock extends Mock {
  readonly baseUrl: string;
  stop(): Promise<void>;
}

/**
 * Starts a mock on `port` (0 picks a free one). The audience defaults to the served origin. Rejects when the port
 * cannot be listened on.
 */
export async function startMock(
  options: MockOptions & { port?: number } = {}
): Promise<RunningMock> {
  // The audience names the port, so the server listens first and keeps the port it is given. Finding a free port,
  // releasing it and listening on it later would let another process take it in between.
  // A request that arrives before the mock exists waits for it.
  let ready: (mock: Mock) => void = () => undefined;
  let failed: (error: unknown) => void = () => undefined;
  const created = new Promise<Mock>((resolve, reject) => {
    ready = resolve;
    failed = reject;
  });
  const server = serve({
    fetch: async (request, env) => (await created).app.fetch(request, env),
    port: options.port ?? 0,
    hostname: '127.0.0.1',
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.once('listening', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const stop = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  const baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  try {
    const mock = await createMock({ ...options, audience: options.audience ?? baseUrl });
    ready(mock);
    return { ...mock, baseUrl, stop };
  } catch (error) {
    created.catch(() => undefined);
    failed(error);
    await stop();
    throw error;
  }
}
