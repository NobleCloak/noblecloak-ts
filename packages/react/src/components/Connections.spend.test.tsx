// @vitest-environment jsdom
import { cleanup, render, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { connectionToolOf } from '../connections-parse.js';
import type { UseConnectionsOptions } from '../connections-types.js';
import { axe } from '../testing/axe.js';
import {
  call,
  inProcessFetch,
  jsonResponse,
  recorder,
  startHarness,
} from '../testing/approvals-harness.js';
import type { Harness, Recorder } from '../testing/approvals-harness.js';
import { useConnections } from '../use-connections.js';
import { ConnectionDetail } from './Connections.js';
import { spendExample } from './ToolSpendEditor.js';

/** "How this tool spends" on the real hook over the contract's mock. */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.stop();
});
afterEach(cleanup);

let unique = 0;

async function registeredWithTools(): Promise<string> {
  unique += 1;
  const created = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/connections', {
    name: `Spend ${String(unique)}`,
    url: `https://spend-ui-${String(unique)}.example.com/mcp`,
    transport: 'mcp',
    owner_kind: 'org',
  });
  const id = ((await created.json()) as { data: { id: string } }).data.id;
  const refreshed = await call(h.baseUrl, h.tokens.admin, 'POST', `/v1/connections/${id}/refresh`);
  if (refreshed.status !== 200) throw new Error(`refresh: ${String(refreshed.status)}`);
  return id;
}

function Detail(props: { readonly id: string; readonly options: UseConnectionsOptions }) {
  const controller = useConnections(props.options);
  return <ConnectionDetail controller={controller} connectionId={props.id} />;
}

const options = (
  rec: Recorder,
  extra: Partial<UseConnectionsOptions> = {}
): UseConnectionsOptions => ({
  baseUrl: h.baseUrl,
  getToken: () => h.tokens.admin,
  fetch: rec.fetch,
  ...extra,
});

const patches = (rec: Recorder) =>
  rec.calls.filter((c) => c.method === 'PATCH' && c.path.startsWith('/v1/tools/'));

async function openEditor(user: ReturnType<typeof userEvent.setup>, container: HTMLElement) {
  const edit = (await within(container).findAllByRole('button', { name: /^How .+ spends$/ }))[0];
  if (edit === undefined) throw new Error('no edit action');
  await user.click(edit);
  const editor = container.querySelector('.nc-conn-tool-facts');
  if (!(editor instanceof HTMLElement)) throw new Error('editor not open');
  return editor;
}

describe('the example of what a call will count as', () => {
  it.each([
    ['.amount', 'minor', 'USD', 'amount: 1250', '$12.50'],
    ['.amount', 'major', 'USD', 'amount: 12.50', '$12.50'],
    ['.order.total', 'minor', 'JPY', 'order.total: 1250', '¥1,250'],
    ['.amount', 'major', 'JPY', 'amount: 1250', '¥1,250'],
    ['.amount', 'minor', 'KWD', 'amount: 1250', 'KWD 1.250'],
    ['[0]', 'minor', 'USD', '[0]: 1250', '$12.50'],
  ] as const)('for %s in %s units of %s', (path, unit, currency, argument, counts) => {
    const example = spendExample(path, unit, currency);
    expect(example.argument).toBe(argument);
    expect(example.counts.replace(/\s/g, ' ')).toBe(counts);
  });
});

describe('how a tool spends', { timeout: 20_000 }, () => {
  it('declares it with an example, sends { spend } alone, shows it again, and removes it', async () => {
    const id = await registeredWithTools();
    const user = userEvent.setup();
    const rec = recorder(inProcessFetch(h.mock));
    const { container } = render(<Detail id={id} options={options(rec)} />);
    let editor = await openEditor(user, container);
    const scoped = () => within(editor);
    await user.click(scoped().getByRole('button', { name: 'Save how it spends' }));
    expect(editor.textContent).toContain('Choose the unit.');
    expect(editor.textContent).toContain('Choose where the currency comes from.');
    expect(patches(rec)).toEqual([]);

    await user.type(
      scoped().getByLabelText('Where the amount is in the call’s arguments'),
      '.amount'
    );
    await user.selectOptions(scoped().getByLabelText('The amount is written in'), 'minor');
    expect(editor.textContent).toContain('amount: 1250 will count as $12.50.');
    await user.selectOptions(scoped().getByLabelText('The currency is'), 'fixed');
    await user.type(scoped().getByLabelText('Currency (three letters)'), 'eur');
    expect(editor.textContent).toContain('will count as €12.50.');
    expect((await axe(editor)).violations).toEqual([]);
    await user.click(scoped().getByRole('button', { name: 'Save how it spends' }));
    await waitFor(() => {
      expect(container.textContent).toMatch(/How .+ spends is saved\./);
    });
    expect(patches(rec).map((c) => c.body)).toEqual([
      { spend: { amount: { path: '.amount', unit: 'minor' }, currency: { fixed: 'EUR' } } },
    ]);
    expect(container.textContent).toContain('Declared');

    editor = await openEditor(user, container);
    expect(scoped().getByLabelText<HTMLInputElement>('Currency (three letters)').value).toBe('EUR');
    await user.selectOptions(scoped().getByLabelText('The currency is'), 'path');
    await user.type(
      scoped().getByLabelText('Where the currency is in the call’s arguments'),
      '.currency'
    );
    expect(editor.textContent).toContain('will count as $12.50 for a call in US dollars.');
    await user.click(scoped().getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(container.textContent).toMatch(/How .+ spends is removed\./);
    });
    expect(patches(rec).at(-1)?.body).toEqual({ spend: null });
  });

  it('refuses a path of another form without a request', async () => {
    const id = await registeredWithTools();
    const user = userEvent.setup();
    const rec = recorder(inProcessFetch(h.mock));
    const { container } = render(<Detail id={id} options={options(rec)} />);
    const editor = await openEditor(user, container);
    await user.type(
      within(editor).getByLabelText('Where the amount is in the call’s arguments'),
      'amount'
    );
    await user.selectOptions(within(editor).getByLabelText('The amount is written in'), 'major');
    await user.selectOptions(within(editor).getByLabelText('The currency is'), 'fixed');
    await user.type(within(editor).getByLabelText('Currency (three letters)'), 'US');
    await user.click(within(editor).getByRole('button', { name: 'Save how it spends' }));
    expect(editor.textContent).toContain('Enter a path such as .amount');
    expect(editor.textContent).toContain('Enter a three-letter currency code');
    expect(patches(rec)).toEqual([]);
  });

  it('is offered no longer after a 403, and not to a read-only host', async () => {
    const id = await registeredWithTools();
    const user = userEvent.setup();
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.method === 'PATCH'
        ? jsonResponse(
            { type: 'https://problems.test/forbidden', title: 'Forbidden', status: 403 },
            403
          )
        : undefined
    );
    const view = render(<Detail id={id} options={options(rec)} />);
    const editor = await openEditor(user, view.container);
    await user.type(
      within(editor).getByLabelText('Where the amount is in the call’s arguments'),
      '.a'
    );
    await user.selectOptions(within(editor).getByLabelText('The amount is written in'), 'major');
    await user.selectOptions(within(editor).getByLabelText('The currency is'), 'fixed');
    await user.type(within(editor).getByLabelText('Currency (three letters)'), 'USD');
    await user.click(within(editor).getByRole('button', { name: 'Save how it spends' }));
    await waitFor(() => {
      expect(view.container.querySelector('.nc-conn-tool-facts')).toBeNull();
    });
    expect(within(view.container).queryByRole('button', { name: /spends$/ })).toBeNull();
    cleanup();
    const host = render(
      <Detail id={id} options={options(recorder(inProcessFetch(h.mock)), { readOnly: true })} />
    );
    await waitFor(() => {
      expect(host.container.querySelector('table')).not.toBeNull();
    });
    expect(host.container.textContent).not.toContain('Spending');
  });

  it('keeps the editor and gives the service’s reason where the plan refuses the write', async () => {
    const id = await registeredWithTools();
    const user = userEvent.setup();
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.method === 'PATCH'
        ? jsonResponse(
            {
              type: 'https://problems.test/entitlement_required',
              title: 'Forbidden',
              status: 403,
              detail: 'The organisation is not entitled to this.',
            },
            403
          )
        : undefined
    );
    const { container } = render(<Detail id={id} options={options(rec)} />);
    const editor = await openEditor(user, container);
    await user.type(
      within(editor).getByLabelText('Where the amount is in the call’s arguments'),
      '.a'
    );
    await user.selectOptions(within(editor).getByLabelText('The amount is written in'), 'major');
    await user.selectOptions(within(editor).getByLabelText('The currency is'), 'fixed');
    await user.type(within(editor).getByLabelText('Currency (three letters)'), 'USD');
    await user.click(within(editor).getByRole('button', { name: 'Save how it spends' }));
    await waitFor(() => {
      expect(editor.textContent).toContain(
        'The service refused this: The organisation is not entitled to this.'
      );
    });
    expect(editor.isConnected).toBe(true);
  });

  it('offers no edit of a declaration it cannot read', async () => {
    const id = await registeredWithTools();
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || c.path !== '/v1/tools') return undefined;
      const body = (await (await real(request)).json()) as { data: { spend?: unknown }[] };
      for (const tool of body.data)
        tool.spend = {
          amount: { path: '.a', unit: 'major' },
          currency: { fixed: 'USD' },
          fee: 1,
        };
      return jsonResponse(body);
    });
    const { container } = render(<Detail id={id} options={options(rec)} />);
    await waitFor(() => {
      expect(container.textContent).toContain('Declared in a way this version cannot read');
    });
    expect(within(container).queryByRole('button', { name: /^How .+ spends$/ })).toBeNull();
  });

  it('keeps a declaration it cannot read, with no way to replace it', () => {
    const tool = connectionToolOf({
      id: 't',
      tool_ref: 'r',
      transport: 'mcp',
      side_effect_level: 'write',
      spend: { amount: { path: '.a', unit: 'major' }, currency: { fixed: 'USD' }, fee: 1 },
    });
    expect(tool).toMatchObject({ spendUnreadable: true });
    expect(tool).not.toHaveProperty('spend');
  });
});
