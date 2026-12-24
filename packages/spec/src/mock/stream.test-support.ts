/** Reading the mock's approval stream in a test. */
import type { Mock } from './app.js';

/**
 * Opens the stream at `query` as `token`, runs `act`, and returns every event delivered until the stream has been
 * quiet for 60 ms.
 */
export async function eventsDuring(
  mock: Mock,
  token: string,
  act: () => Promise<unknown>,
  query = ''
): Promise<Record<string, unknown>[]> {
  const response = await mock.app.request(`/v1/approvals/stream${query}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (response.status !== 200) throw new Error(`the stream answered ${String(response.status)}`);
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  await act();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const next = await Promise.race([
        reader.read(),
        new Promise<'quiet'>((resolve) => {
          setTimeout(() => {
            resolve('quiet');
          }, 60);
        }),
      ]);
      if (next === 'quiet' || next.done) break;
      buffer += decoder.decode(next.value);
    }
  } finally {
    await reader.cancel();
  }
  return buffer
    .split('\n\n')
    .map((frame) => frame.split('\n').find((l) => l.startsWith('data: ')))
    .filter((line): line is string => line !== undefined)
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>);
}
