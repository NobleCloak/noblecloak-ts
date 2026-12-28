// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PoliciesController, ToolInfo, UsePoliciesOptions } from '../permissions-types.js';
import { axe } from '../testing/axe.js';
import {
  call,
  inProcessFetch,
  jsonResponse,
  recorder,
  startHarness,
} from '../testing/approvals-harness.js';
import type { Harness, Recorder } from '../testing/approvals-harness.js';
import { usePolicies } from '../use-policies.js';
import { browserTimeZone } from './limit-form-model.js';
import { Permissions } from './Permissions.js';
import type { PermissionsProps } from './Permissions.js';

/** The Limits section on the real hook over the contract's mock: what is written is what the sentence said. */
const REFUND = 'mcp:stripe:create_refund';
let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  cleanup();
  await h.stop();
});

let seen: PoliciesController | undefined;
function Probe(props: {
  readonly options: UsePoliciesOptions;
  readonly extra?: Partial<PermissionsProps>;
}) {
  const controller = usePolicies(props.options);
  seen = controller;
  return <Permissions controller={controller} {...props.extra} />;
}

interface Opened {
  readonly rec: Recorder;
  readonly section: HTMLElement;
  readonly user: ReturnType<typeof userEvent.setup>;
  unmount(): void;
}

async function open(
  extra: Partial<PermissionsProps> = {},
  options: Partial<UsePoliciesOptions> = {},
  rec: Recorder = recorder(inProcessFetch(h.mock))
): Promise<Opened> {
  const view = render(
    <Probe
      options={{
        baseUrl: h.baseUrl,
        getToken: () => h.tokens.admin,
        fetch: rec.fetch,
        ...options,
      }}
      extra={extra}
    />
  );
  const section = await waitFor(() => {
    const heading = [...document.querySelectorAll('h3')].find((e) => e.textContent === 'Limits');
    const found = heading?.closest('section');
    if (found === null || found === undefined) throw new Error('no Limits section');
    // The built-in tools arrive after the table.
    expect(seen?.builtInTools).toBeDefined();
    expect(seen?.others.status).toBe('ready');
    return found;
  });
  return { rec, section, user: userEvent.setup(), unmount: view.unmount };
}

const row = (section: HTMLElement, name: string): HTMLElement => {
  const found = [...section.querySelectorAll('li')].find(
    (li) => li.querySelector('strong')?.textContent === name
  );
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};

const form = (section: HTMLElement): HTMLElement => {
  const found = section.querySelector('.nc-perm-form');
  if (!(found instanceof HTMLElement)) throw new Error('no form');
  return found;
};
const sentence = (section: HTMLElement): string =>
  form(section).querySelector('.nc-perm-sentence')?.textContent ?? '';

const field = (section: HTMLElement, label: string): HTMLElement =>
  within(form(section)).getByLabelText(label);

async function addEveryone(o: Opened): Promise<void> {
  await o.user.click(within(form(o.section)).getByRole('button', { name: 'Add to Who' }));
}

const posted = (rec: Recorder): unknown =>
  rec.calls.find((c) => c.method === 'POST' && c.path === '/v1/policies')?.body;

describe('the Limits section', { timeout: 30_000 }, () => {
  it('lists the limits with their sentences and states, and the built-in ceiling', async () => {
    const o = await open();
    expect(o.section.textContent).toContain(
      'Everyone, each: 300 calls a minute, unless a published limit on all tools by the minute covers them.'
    );
    const cap = row(o.section, 'Refund cap');
    expect(cap.textContent).toContain('Published');
    expect(cap.textContent).toContain(
      `role support, together: $5,000 a day, tools ${REFUND}. A call over it needs approval. Periods follow UTC time.`
    );
    await waitFor(() => {
      expect(cap.textContent).toMatch(/\$3,200 used\. Resets .+ \(UTC\)\./);
    });
    // Neither is among the other policies.
    expect(screen.getByText('Other policies').closest('section')?.textContent).not.toContain(
      'Refund cap'
    );
    expect((await axe(o.section)).violations).toEqual([]);
  });

  it('reads the callers of an each limit only when they are opened', async () => {
    const o = await open();
    const daily = row(o.section, 'Daily refunds');
    const reads = (): number =>
      o.rec.calls.filter((c) => c.path.endsWith('/spending') && c.path.includes('pol_daily'))
        .length;
    await waitFor(() => {
      expect(row(o.section, 'Refund cap').textContent).toContain('used');
    });
    const before = o.rec.calls.filter((c) => c.path.endsWith('/spending')).length;
    expect(before).toBe(1);
    expect(reads()).toBe(0);
    await o.user.click(within(daily).getByRole('button', { name: 'Show what each caller used' }));
    await waitFor(() => {
      expect(daily.textContent).toContain('user user_member: $120');
    });
    expect(daily.textContent).toContain('service svc_adapter: $45.50');
    expect(daily.textContent).toMatch(/Resets /);
  });

  it('shows nothing of the usage to a reader the service refuses', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.path.endsWith('/spending')
        ? jsonResponse(
            { type: 'https://problems.test/forbidden', title: 'Forbidden', status: 403 },
            403
          )
        : undefined
    );
    const o = await open({}, {}, rec);
    await waitFor(() => {
      expect(rec.calls.some((c) => c.path.endsWith('/spending'))).toBe(true);
    });
    expect(row(o.section, 'Refund cap').textContent).not.toMatch(/used|could not be read|Resets/);
  });

  it('asks in order, chooses nothing for each or together, and writes what the sentence says', async () => {
    const o = await open();
    await o.user.click(within(o.section).getByRole('button', { name: 'New limit' }));
    await o.user.selectOptions(field(o.section, 'What is limited'), 'spending');
    const labels = [...form(o.section).querySelectorAll('label, legend')].map((e) =>
      e.textContent.trim()
    );
    const order = [
      'What is limited',
      'Who',
      'Each or together',
      'Tools',
      'Amount, in whole units of the currency (dollars, not cents)',
      'A call that would pass it',
      'Except',
      'Name (optional)',
    ].map((label) => labels.indexOf(label));
    expect(order.every((at, i) => at >= 0 && (i === 0 || at > (order[i - 1] ?? 0)))).toBe(true);
    expect((field(o.section, 'Each or together') as HTMLSelectElement).value).toBe('');
    expect((field(o.section, 'Time zone') as HTMLInputElement).value).toBe(browserTimeZone());
    expect(sentence(o.section)).toBe('Fill in the fields to see what this will do.');

    await o.user.selectOptions(field(o.section, 'Who: kind of caller'), 'role');
    await o.user.selectOptions(field(o.section, 'Who: role'), 'member');
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Add to Who' }));
    await o.user.selectOptions(field(o.section, 'Which tools'), 'named');
    const tools = within(form(o.section)).getByRole('group', { name: 'Tools' });
    // Only tools that say how they spend, the built-in one with what it spends.
    expect(within(tools).getAllByRole('checkbox')).toHaveLength(1);
    expect(tools.textContent).toContain(
      'Amount at .amount in minor units (cents), currency at .currency.'
    );
    await o.user.click(within(tools).getByRole('checkbox'));
    await o.user.type(
      field(o.section, 'Amount, in whole units of the currency (dollars, not cents)'),
      '750'
    );
    await o.user.type(field(o.section, 'Currency (three letters)'), 'usd');
    // Everything but each or together: no sentence, and no save.
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save and publish' }));
    expect(form(o.section).textContent).toContain('Choose each or together.');
    expect(posted(o.rec)).toBeUndefined();
    await o.user.selectOptions(field(o.section, 'Each or together'), 'each');
    await o.user.selectOptions(field(o.section, 'For each'), 'month');
    await o.user.selectOptions(field(o.section, 'A call that would pass it'), 'ask');
    await o.user.clear(field(o.section, 'Time zone'));
    await o.user.type(field(o.section, 'Time zone'), 'America/New_York');
    await o.user.type(field(o.section, 'Name (optional)'), 'Members monthly');
    const said = sentence(o.section);
    expect(said).toBe(
      `role member, each: $750 a month, tools ${REFUND}. A call over it needs approval. Periods follow America/New_York time.`
    );
    expect(form(o.section).textContent).toContain(
      'Agents and services that sign in with their own credential'
    );
    expect(form(o.section).textContent).not.toContain('starts a new total from zero');
    // The published limits on the same tool that everyone is under are named.
    expect(form(o.section).textContent).toContain(
      'These published limits also cover some of these callers and tools: Daily refunds. Every one of them must have room.'
    );
    expect((await axe(form(o.section))).violations).toEqual([]);

    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save and publish' }));
    await waitFor(() => {
      expect(o.section.textContent).toContain('Published Members monthly.');
    });
    expect(posted(o.rec)).toEqual({
      kind: 'spending',
      name: 'Members monthly',
      subjects: [{ type: 'role', id: 'member' }],
      targets: { tools: [REFUND] },
      config: {
        limit: { amount: 750, currency: 'USD' },
        per: 'month',
        total: 'each',
        over: 'ask',
        time_zone: 'America/New_York',
      },
    });
    o.unmount();
    const again = await open();
    expect(row(again.section, 'Members monthly').querySelector('p')?.textContent).toBe(said);
  });

  it('unticks a tool that says nothing of spending when calls becomes spending', async () => {
    const o = await open();
    await o.user.click(within(o.section).getByRole('button', { name: 'New limit' }));
    await addEveryone(o);
    await o.user.selectOptions(field(o.section, 'Which tools'), 'named');
    const tools = (): HTMLElement => within(form(o.section)).getByRole('group', { name: 'Tools' });
    await o.user.click(within(tools()).getByRole('checkbox', { name: 'mcp:payments:send_payout' }));
    await o.user.click(within(tools()).getByRole('checkbox', { name: REFUND }));
    await o.user.selectOptions(field(o.section, 'What is limited'), 'spending');
    expect(tools().textContent).not.toContain('mcp:payments:send_payout');
    expect(within(tools()).getByRole<HTMLInputElement>('checkbox', { name: REFUND }).checked).toBe(
      true
    );
    await o.user.selectOptions(field(o.section, 'Each or together'), 'each');
    await o.user.type(field(o.section, 'Currency (three letters)'), 'USD');
    await o.user.type(
      field(o.section, 'Amount, in whole units of the currency (dollars, not cents)'),
      '5'
    );
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(o.section.querySelector('.nc-perm-form')).toBeNull();
    });
    expect(posted(o.rec)).toMatchObject({ kind: 'spending', targets: { tools: [REFUND] } });
  });

  it('starts an all-tools, by-the-minute limit for the organisation from the built-in one', async () => {
    const o = await open();
    await o.user.click(
      within(o.section).getByRole('button', { name: 'Change the built-in limit on calls' })
    );
    expect(sentence(o.section)).toBe('Everyone: 300 calls a minute, all tools');
    await o.user.clear(field(o.section, 'Calls'));
    await o.user.type(field(o.section, 'Calls'), '900');
    await o.user.selectOptions(field(o.section, 'Except: kind of caller'), 'service');
    await o.user.type(field(o.section, 'Except: id'), 'sp_nightly');
    // Chosen and not added: nothing is saved without it.
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save and publish' }));
    expect(form(o.section).textContent).toContain('Add this caller, or clear it.');
    expect(posted(o.rec)).toBeUndefined();
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Add to Except' }));
    const said = sentence(o.section);
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save and publish' }));
    await waitFor(() => {
      expect(o.section.querySelector('.nc-perm-form')).toBeNull();
    });
    expect(posted(o.rec)).toEqual({
      kind: 'call_limit',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
      config: { calls: 900, per: 'minute', except: [{ type: 'service', id: 'sp_nightly' }] },
    });
    o.unmount();
    const again = await open();
    expect([...again.section.querySelectorAll('li p')].map((p) => p.textContent)).toContain(said);
  });

  it('says which limit replaces the built-in ceiling, and then starts no second one from it', async () => {
    const made = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/policies', {
      kind: 'call_limit',
      name: 'Org',
      subjects: [{ type: 'organization' }],
      config: { calls: 500, per: 'minute' },
    });
    expect(made.status).toBe(201);
    const o = await open();
    const ceiling = (): HTMLElement => row(o.section, 'Built-in');
    // A draft replaces nothing.
    expect(ceiling().textContent).not.toContain('Replaced');
    await o.user.click(within(o.section).getByRole('button', { name: 'Publish Org' }));
    await o.user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publish' })
    );
    await waitFor(() => {
      expect(ceiling().textContent).toContain(
        'Replaced for the callers these published limits cover: Org.'
      );
    });
    expect(within(ceiling()).queryByRole('button')).toBeNull();
  });

  it.each(['1,000', '$5', '5 0', '10.50'])(
    'refuses %j for JPY with a message and sends nothing',
    async (typed) => {
      const o = await open();
      await o.user.click(within(o.section).getByRole('button', { name: 'New limit' }));
      await o.user.selectOptions(field(o.section, 'What is limited'), 'spending');
      await addEveryone(o);
      await o.user.selectOptions(field(o.section, 'Each or together'), 'each');
      await o.user.type(field(o.section, 'Currency (three letters)'), 'JPY');
      await o.user.type(
        field(o.section, 'Amount, in whole units of the currency (dollars, not cents)'),
        typed
      );
      expect(form(o.section).textContent).toContain(
        typed === '10.50' ? 'does not have that many decimals' : 'Enter digits only'
      );
      await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
      expect(posted(o.rec)).toBeUndefined();
    }
  );

  it('tells the second administrator, keeps what was typed, and then writes over knowingly', async () => {
    const o = await open();
    await o.user.click(
      within(row(o.section, 'Refund cap')).getByRole('button', { name: 'Edit Refund cap' })
    );
    await waitFor(() => form(o.section));
    expect(form(o.section).textContent).toContain('starts a new total from zero');
    const amount = field(o.section, 'Amount, in whole units of the currency (dollars, not cents)');
    expect((amount as HTMLInputElement).value).toBe('5000');
    await o.user.clear(amount);
    await o.user.type(amount, '6000');
    const theirs = await call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
      kind: 'spending',
      name: 'Refund cap',
      subjects: [{ type: 'role', id: 'support' }],
      targets: { tools: [REFUND] },
      config: { limit: { amount: 100, currency: 'USD' }, per: 'day', total: 'together' },
    });
    expect(theirs.status).toBe(200);
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(form(o.section).textContent).toContain('This draft changed since it was shown.');
    });
    expect((amount as HTMLInputElement).value).toBe('6000');
    expect(o.rec.calls.filter((c) => c.method === 'PUT')).toEqual([]);
    await o.user.click(
      within(form(o.section)).getByRole('button', { name: 'Read the latest version' })
    );
    await waitFor(() => {
      expect(form(o.section).textContent).toContain('The latest version says: role support');
    });
    expect(form(o.section).textContent).toContain('$100 a day');
    expect((amount as HTMLInputElement).value).toBe('6000');
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(o.section.querySelector('.nc-perm-form')).toBeNull();
    });
    const cap = row(o.section, 'Refund cap');
    expect(cap.textContent).toContain('Published, with unpublished changes');
    expect(cap.textContent).toContain('The unpublished draft says: role support, together: $6,000');
    // Not in the Drafts tray of tool policies.
    expect(screen.getByText('Drafts').closest('section')?.textContent).not.toContain('Refund cap');
  });

  it('reads the draft of a published limit written elsewhere, and publishes and retires after a confirm', async () => {
    await call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
      kind: 'spending',
      name: 'Refund cap',
      subjects: [{ type: 'role', id: 'support' }],
      targets: { tools: [REFUND] },
      config: { limit: { amount: 100, currency: 'USD' }, per: 'day', total: 'together' },
    });
    const o = await open();
    const publish = await within(o.section).findByRole('button', { name: 'Publish Refund cap' });
    await o.user.click(publish);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('$100 a day');
    expect(dialog.textContent).toContain('Daily refunds. Every one of them must have room.');
    await o.user.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() => {
      expect(o.section.textContent).toContain('Published Refund cap.');
    });
    await o.user.click(
      within(row(o.section, 'Refund cap')).getByRole('button', { name: 'Retire Refund cap' })
    );
    await o.user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Retire it' })
    );
    await waitFor(() => {
      expect(seen?.others.policies.map((p) => p.policy.id)).not.toContain('pol_refund_cap');
    });
  });

  it('discards the draft of a published limit after a confirm, and shows it published', async () => {
    await call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
      kind: 'spending',
      name: 'Refund cap',
      subjects: [{ type: 'role', id: 'support' }],
      targets: { tools: [REFUND] },
      config: { limit: { amount: 100, currency: 'USD' }, per: 'day', total: 'together' },
    });
    const rec = recorder(inProcessFetch(h.mock));
    // The lists are not read again after the discard, so the row shows what the store itself dropped.
    let cut = false;
    rec.intercept((c) => {
      if (c.method === 'DELETE') cut = true;
      return cut && c.method === 'GET' && c.path === '/v1/policies'
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined;
    });
    const o = await open({}, {}, rec);
    await o.user.click(
      await within(o.section).findByRole('button', {
        name: 'Discard the draft of Refund cap',
      })
    );
    await o.user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' })
    );
    await waitFor(() => {
      expect(o.section.textContent).toContain('The draft of Refund cap was discarded.');
    });
    const cap = row(o.section, 'Refund cap');
    expect(cap.textContent).toContain('Published');
    expect(cap.textContent).not.toContain('unpublished');
  });

  it('shows a limit with a member it does not know, and offers nothing that would write it', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || c.path !== '/v1/policies') return undefined;
      const body = (await (await real(request)).json()) as {
        data: { id: string; config: Record<string, unknown> }[];
      };
      for (const policy of body.data) if (policy.id === 'pol_refund_cap') policy.config.burst = 9;
      return jsonResponse(body);
    });
    const o = await open({}, {}, rec);
    const cap = row(o.section, 'Refund cap');
    expect(cap.textContent).toContain('holds something this version cannot read');
    expect(cap.textContent).toContain('"burst": 9');
    expect(within(cap).queryByRole('button', { name: /^Edit|^Publish|used$/ })).toBeNull();
  });

  it('shows a subject with a member it does not know, and offers no edit', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || c.path !== '/v1/policies') return undefined;
      const body = (await (await real(request)).json()) as {
        data: { id: string; subjects: Record<string, unknown>[] }[];
      };
      for (const policy of body.data)
        if (policy.id === 'pol_refund_cap')
          for (const subject of policy.subjects) subject.unless = 'weekends';
      return jsonResponse(body);
    });
    const o = await open({}, {}, rec);
    const cap = row(o.section, 'Refund cap');
    expect(cap.textContent).toContain('"unless": "weekends"');
    expect(within(cap).queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('shows as sent a pending draft it cannot read, under what is in force', async () => {
    await call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
      kind: 'spending',
      name: 'Refund cap',
      subjects: [{ type: 'role', id: 'support' }],
      targets: { tools: [REFUND] },
      config: { limit: { amount: 100, currency: 'USD' }, per: 'day', total: 'together' },
    });
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || !c.path.endsWith('/pol_refund_cap/versions')) return undefined;
      const body = (await (await real(request)).json()) as {
        data: { state: string; config: Record<string, unknown> }[];
      };
      for (const version of body.data) if (version.state === 'draft') version.config.burst = 9;
      return jsonResponse(body);
    });
    const o = await open({}, {}, rec);
    const cap = (): HTMLElement => row(o.section, 'Refund cap');
    await waitFor(() => {
      expect(cap().textContent).toContain('The unpublished draft holds something');
    });
    expect(cap().textContent).toContain('"burst": 9');
    expect(cap().textContent).toContain('$5,000 a day');
    expect(within(cap()).queryByRole('button', { name: 'Publish Refund cap' })).toBeNull();
  });

  it('names the payment tools that say nothing, as buttons only where the host can open them', async () => {
    const o = await open();
    expect(o.section.textContent).toContain('mcp:payments:send_payout');
    expect(o.section.textContent).toContain('under “How this tool spends”.');
    expect(
      within(o.section).queryByRole('button', { name: 'mcp:payments:send_payout' })
    ).toBeNull();
    o.unmount();
    const opened: ToolInfo[] = [];
    const withHost = await open({
      onOpenTool: (tool) => {
        opened.push(tool);
      },
    });
    await withHost.user.click(
      within(withHost.section).getByRole('button', { name: 'mcp:payments:send_payout' })
    );
    expect(opened.map((tool) => tool.toolRef)).toEqual(['mcp:payments:send_payout']);
    expect(withHost.section.textContent).not.toContain('under “How this tool spends”.');
  });

  it('announces the sentence, and deletes a draft never published after a confirm', async () => {
    const o = await open();
    await o.user.click(
      within(o.section).getByRole('button', { name: 'Change the built-in limit on calls' })
    );
    expect(within(form(o.section)).getByRole('status').textContent).toBe(
      'Everyone: 300 calls a minute, all tools'
    );
    await o.user.type(field(o.section, 'Name (optional)'), 'Only a plan');
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(row(o.section, 'Only a plan').textContent).toContain('Draft, not in force');
    });
    expect(screen.getByText('Drafts').closest('section')?.textContent).not.toContain('Only a plan');
    await o.user.click(
      within(row(o.section, 'Only a plan')).getByRole('button', {
        name: 'Discard the draft of Only a plan',
      })
    );
    await o.user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' })
    );
    // On a slow machine the sentence can be on screen a moment before the row leaves.
    await waitFor(() => {
      expect(o.section.textContent).toContain('deleted');
      expect(
        [...o.section.querySelectorAll('li strong')].map((name) => name.textContent)
      ).not.toContain('Only a plan');
      expect(seen?.limitDrafts).toEqual([]);
    });
  });

  it('reads further callers of an each limit page by page', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) => {
      if (!c.path.endsWith('/pol_daily_each/spending')) return undefined;
      const second = c.query.includes('cursor=2');
      return jsonResponse({
        data: {
          period: { starts_at: '2026-12-27T00:00:00Z', resets_at: '2026-12-28T00:00:00Z' },
          limit: { amount: 2500, currency: 'USD' },
          total: 'each',
          callers: [{ caller: { type: 'user', id: second ? 'b' : 'a' }, spent: second ? 1 : 2 }],
        },
        meta: { next: second ? null : '2' },
      });
    });
    const o = await open({}, {}, rec);
    const daily = row(o.section, 'Daily refunds');
    await o.user.click(within(daily).getByRole('button', { name: 'Show what each caller used' }));
    await o.user.click(await within(daily).findByRole('button', { name: 'Show more callers' }));
    await waitFor(() => {
      expect(daily.textContent).toContain('user b: $1');
    });
    expect(daily.textContent).toContain('user a: $2');
    expect(within(daily).queryByRole('button', { name: 'Show more callers' })).toBeNull();
  });

  it('opens no form on a newest version it cannot read, from Edit or from reading it again', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    let newer = false;
    rec.intercept(async (c, request) => {
      if (!newer || c.method !== 'GET' || !c.path.endsWith('/pol_refund_cap/versions'))
        return undefined;
      const body = (await (await real(request)).json()) as {
        data: { config: Record<string, unknown> }[];
      };
      for (const version of body.data) version.config.burst = 9;
      return jsonResponse(body);
    });
    const o = await open({}, {}, rec);
    const edit = (): HTMLElement =>
      within(row(o.section, 'Refund cap')).getByRole('button', { name: 'Edit Refund cap' });
    newer = true;
    await o.user.click(edit());
    await waitFor(() => {
      expect(o.section.textContent).toContain('holds something this version cannot read, so it');
    });
    expect(o.section.querySelector('.nc-perm-form')).toBeNull();

    newer = false;
    await o.user.click(edit());
    await waitFor(() => form(o.section));
    // Somebody writes a newer version between the form's opening and its save.
    newer = true;
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await o.user.click(
      await within(form(o.section)).findByRole('button', { name: 'Read the latest version' })
    );
    await waitFor(() => {
      expect(form(o.section).textContent).toContain('holds something this version cannot read');
    });
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(form(o.section).textContent).toContain('This draft changed since it was shown.');
    });
    expect(rec.calls.filter((c) => c.method === 'PUT')).toEqual([]);
  });

  it('says that the tools the deployment provides could not be read', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.query.includes('built_in')
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined
    );
    render(
      <Probe options={{ baseUrl: h.baseUrl, getToken: () => h.tokens.admin, fetch: rec.fetch }} />
    );
    await waitFor(() => {
      expect(document.body.textContent).toContain(
        'The tools the deployment provides could not be read, so the forms do not offer them.'
      );
    });
  });

  it('says a draft was saved and not published, and writes that draft again on a retry', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.method === 'POST' && c.path.endsWith('/publish')
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined
    );
    const o = await open({}, {}, rec);
    await o.user.click(
      within(o.section).getByRole('button', { name: 'Change the built-in limit on calls' })
    );
    await o.user.type(field(o.section, 'Name (optional)'), 'Not yet');
    const publish = (): HTMLElement =>
      within(form(o.section)).getByRole('button', { name: 'Save and publish' });
    const publishes = (): number => rec.calls.filter((c) => c.path.endsWith('/publish')).length;
    await o.user.click(publish());
    await waitFor(() => {
      expect(form(o.section).textContent).toContain('The draft was saved. It was not published.');
    });
    expect((field(o.section, 'Name (optional)') as HTMLInputElement).value).toBe('Not yet');
    await o.user.click(publish());
    await waitFor(() => {
      expect(publishes()).toBe(2);
    });
    expect(rec.calls.filter((c) => c.method === 'POST' && c.path === '/v1/policies')).toHaveLength(
      1
    );
    const id = rec.calls.find((c) => c.path.endsWith('/publish'))?.path.split('/')[3] ?? '';
    expect(rec.calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([
      `/v1/policies/${id}`,
    ]);
  });

  it('writes no exception that was removed', async () => {
    const o = await open();
    await o.user.click(
      within(o.section).getByRole('button', { name: 'Change the built-in limit on calls' })
    );
    for (const id of ['sp_one', 'sp_two']) {
      await o.user.selectOptions(field(o.section, 'Except: kind of caller'), 'service');
      await o.user.type(field(o.section, 'Except: id'), id);
      await o.user.click(within(form(o.section)).getByRole('button', { name: 'Add to Except' }));
    }
    await o.user.click(within(form(o.section)).getByRole('button', { name: /^Remove .*sp_one/ }));
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(o.section.querySelector('.nc-perm-form')).toBeNull();
    });
    expect(posted(o.rec)).toMatchObject({
      config: { except: [{ type: 'service', id: 'sp_two' }] },
    });
    expect(JSON.stringify(posted(o.rec))).not.toContain('sp_one');
  });

  it('says that a pending draft could not be read, and reads it again on request', async () => {
    await call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
      kind: 'spending',
      name: 'Refund cap',
      subjects: [{ type: 'role', id: 'support' }],
      targets: { tools: [REFUND] },
      config: { limit: { amount: 100, currency: 'USD' }, per: 'day', total: 'together' },
    });
    let down = true;
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      down && c.path.endsWith('/pol_refund_cap/versions')
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined
    );
    const o = await open({}, {}, rec);
    const cap = (): HTMLElement => row(o.section, 'Refund cap');
    await waitFor(() => {
      expect(cap().textContent).toContain('The unpublished draft could not be read.');
    });
    expect(within(cap()).queryByRole('button', { name: 'Publish Refund cap' })).toBeNull();
    down = false;
    await o.user.click(
      within(cap()).getByRole('button', { name: 'Read the draft of Refund cap again' })
    );
    await within(o.section).findByRole('button', { name: 'Publish Refund cap' });
    expect(cap().textContent).not.toContain('could not be read.');
  });

  it('reads a draft written elsewhere after one was discarded here, under the same version', async () => {
    const put = (amount: number) =>
      call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
        kind: 'spending',
        name: 'Refund cap',
        subjects: [{ type: 'role', id: 'support' }],
        targets: { tools: [REFUND] },
        config: { limit: { amount, currency: 'USD' }, per: 'day', total: 'together' },
      });
    await put(100);
    const o = await open();
    const cap = (): HTMLElement => row(o.section, 'Refund cap');
    await o.user.click(
      await within(o.section).findByRole('button', { name: 'Discard the draft of Refund cap' })
    );
    await o.user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' })
    );
    await waitFor(() => {
      expect(cap().textContent).not.toContain('unpublished');
    });
    const version = await put(200);
    expect(version.status).toBe(200);
    // Any write of the store's reads the lists again.
    await seen?.create({
      kind: 'call_limit',
      name: 'Another',
      subjects: [{ type: 'organization' }],
      targets: 'all',
      config: { calls: 5, per: 'hour' },
    });
    await waitFor(() => {
      expect(cap().textContent).toContain(
        'The unpublished draft says: role support, together: $200'
      );
    });
    expect(within(cap()).getByRole('button', { name: 'Publish Refund cap' })).toBeDefined();
  });

  it('keeps an open form as typed through a reload, a failed one and its retry too', async () => {
    let down = false;
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      down && c.path === '/v1/tools'
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined
    );
    const o = await open({}, {}, rec);
    await o.user.click(within(o.section).getByRole('button', { name: 'New limit' }));
    await o.user.type(field(o.section, 'Name (optional)'), 'Half typed');
    const typed = (): string | undefined =>
      document.querySelector<HTMLInputElement>('.nc-perm-form input[maxlength="200"]')?.value;

    let reload: Promise<void> | undefined;
    act(() => {
      reload = seen?.refresh();
    });
    // While it reads, only the loading text shows.
    expect(seen?.status).toBe('loading');
    expect(screen.queryByRole('button', { name: 'New limit' })).toBeNull();
    expect(typed()).toBe('Half typed');
    await act(async () => {
      await reload;
    });
    expect(typed()).toBe('Half typed');

    down = true;
    await act(async () => {
      await seen?.refresh();
    });
    expect(seen?.status).toBe('error');
    expect(screen.queryByRole('button', { name: 'New limit' })).toBeNull();
    down = false;
    await o.user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'New limit' })).toBeDefined();
    });
    expect(typed()).toBe('Half typed');
  });

  it('reads what has been used again after a reload', async () => {
    let spent = 3200;
    const inner = inProcessFetch(h.mock);
    const rec = recorder(async (input, init) => {
      const response = await inner(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (!url.includes('/pol_refund_cap/spending')) return response;
      const body = (await response.json()) as { data: object };
      return jsonResponse({ ...body, data: { ...body.data, spent } });
    });
    const o = await open({}, {}, rec);
    await waitFor(() => {
      expect(row(o.section, 'Refund cap').textContent).toContain('$3,200 used.');
    });
    spent = 4100;
    await act(async () => {
      await seen?.refresh();
    });
    await waitFor(() => {
      expect(row(o.section, 'Refund cap').textContent).toContain('$4,100 used.');
    });
  });

  it('closes an open confirmation when a reload hides its section', async () => {
    const made = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      name: 'Not interns',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
      config: { actions: ['attach'], except: [{ role: 'member' }] },
    });
    expect(made.status).toBe(201);
    const o = await open();
    // Not by role: a dialog under a hidden ancestor still counts as open to the browser, and no query by role sees it.
    const shown = (): Element | null => document.querySelector('dialog[open]');
    for (const section of ['Limits', 'Who may connect or attach']) {
      const heading = [...document.querySelectorAll('h3')].find((e) => e.textContent === section);
      const found = heading?.closest('section');
      if (found === null || found === undefined) throw new Error(`no ${section} section`);
      await o.user.click(
        within(found).getAllByRole('button', { name: /^Retire|^Discard the draft/ })[0] ??
          document.body
      );
      expect(shown()).not.toBeNull();

      let reload: Promise<void> | undefined;
      act(() => {
        reload = seen?.refresh();
      });
      expect(seen?.status).toBe('loading');
      expect(shown()).toBeNull();
      await act(async () => {
        await reload;
      });
      expect(shown()).toBeNull();
    }
  });

  it('mounts no section before the module has been ready', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.path === '/v1/tools' && !c.query.includes('built_in')
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined
    );
    render(
      <Probe options={{ baseUrl: h.baseUrl, getToken: () => h.tokens.admin, fetch: rec.fetch }} />
    );
    await waitFor(() => {
      expect(seen?.status).toBe('error');
      expect(seen?.facts?.spendingLimits).toBe(true);
    });
    expect(document.querySelector('.nc-perm-section')).toBeNull();
  });

  it('writes the latest description, and says the latest name before writing over it', async () => {
    const o = await open();
    await o.user.click(
      within(row(o.section, 'Refund cap')).getByRole('button', { name: 'Edit Refund cap' })
    );
    await waitFor(() => form(o.section));
    const theirs = await call(h.baseUrl, h.tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
      kind: 'spending',
      name: 'Support refunds',
      description: 'Agreed with finance.',
      subjects: [{ type: 'role', id: 'support' }],
      targets: { tools: [REFUND] },
      config: { limit: { amount: 100, currency: 'USD' }, per: 'day', total: 'together' },
    });
    expect(theirs.status).toBe(200);
    const save = (): HTMLElement =>
      within(form(o.section)).getByRole('button', { name: 'Save draft' });
    await o.user.click(save());
    await o.user.click(
      await within(form(o.section)).findByRole('button', { name: 'Read the latest version' })
    );
    await waitFor(() => {
      expect(form(o.section).textContent).toContain(
        'It is named “Support refunds”; saving puts the name in this form.'
      );
    });
    await o.user.click(save());
    await waitFor(() => {
      expect(o.section.querySelector('.nc-perm-form')).toBeNull();
    });
    expect(o.rec.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      name: 'Refund cap',
      description: 'Agreed with finance.',
    });
  });

  it('offers a tool whose spend it cannot read, and says that it cannot', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || c.path !== '/v1/tools') return undefined;
      const body = (await (await real(request)).json()) as {
        data: { spend?: Record<string, unknown> }[];
      };
      for (const tool of body.data) if (tool.spend !== undefined) tool.spend.fee = 1;
      return jsonResponse(body);
    });
    const o = await open({}, {}, rec);
    await o.user.click(within(o.section).getByRole('button', { name: 'New limit' }));
    await o.user.selectOptions(field(o.section, 'Which tools'), 'named');
    const tools = (): HTMLElement => within(form(o.section)).getByRole('group', { name: 'Tools' });
    await o.user.click(within(tools()).getByRole('checkbox', { name: REFUND }));
    await o.user.selectOptions(field(o.section, 'What is limited'), 'spending');
    expect(within(tools()).getByRole<HTMLInputElement>('checkbox', { name: REFUND }).checked).toBe(
      true
    );
    expect(tools().textContent).toContain(
      'how it spends is declared in a way this version cannot read'
    );
    expect(tools().textContent).not.toContain('does not say how much it spends');
  });

  it('reads a shared total again on request after a failed read', async () => {
    let down = true;
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      down && c.path.endsWith('/pol_refund_cap/spending')
        ? jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500)
        : undefined
    );
    const o = await open({}, {}, rec);
    const cap = (): HTMLElement => row(o.section, 'Refund cap');
    await waitFor(() => {
      expect(cap().textContent).toContain('What has been used could not be read.');
    });
    down = false;
    await o.user.click(within(cap()).getByRole('button', { name: 'Read it again' }));
    await waitFor(() => {
      expect(cap().textContent).toContain('$3,200 used.');
    });
    expect(cap().textContent).not.toContain('could not be read.');
  });

  it('is read-only where authoring is off', async () => {
    const o = await open({}, { readOnly: true });
    expect(o.section.textContent).toContain('Refund cap');
    expect(
      within(o.section).queryByRole('button', { name: /^New|^Edit|^Retire|^Change|^Publish/ })
    ).toBeNull();
  });

  it('gives the service’s reason where the plan lacks the limit, and keeps the form', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.method === 'POST' && c.path === '/v1/policies'
        ? jsonResponse(
            {
              type: 'https://problems.test/entitlement_required',
              title: 'Forbidden',
              status: 403,
              detail: 'The organisation is not entitled to policy.advanced_kinds.enabled.',
            },
            403
          )
        : undefined
    );
    const o = await open({}, {}, rec);
    await o.user.click(
      within(o.section).getByRole('button', { name: 'Change the built-in limit on calls' })
    );
    await o.user.click(within(form(o.section)).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(form(o.section).textContent).toContain(
        'The service refused this: The organisation is not entitled to policy.advanced_kinds.enabled.'
      );
    });
    expect(within(o.section).getByRole('button', { name: 'New limit' })).toBeDefined();
  });

  it('is absent where neither feature is listed, and offers one kind where one is', async () => {
    await h.stop();
    h = await startHarness({ spendingLimits: false, callLimits: false, availability: false });
    const rec = recorder(inProcessFetch(h.mock));
    render(
      <Probe options={{ baseUrl: h.baseUrl, getToken: () => h.tokens.admin, fetch: rec.fetch }} />
    );
    await waitFor(() => {
      expect(seen?.others.status).toBe('ready');
      expect(document.body.textContent).toContain('Other policies');
    });
    expect(screen.queryByText('Limits')).toBeNull();
    expect(screen.queryByText('Who may connect or attach')).toBeNull();
    // Nothing of the limit screens is read either, though the service lists built-in tools.
    expect(rec.calls.filter((c) => c.query.includes('built_in'))).toEqual([]);
    cleanup();
    await h.stop();
    h = await startHarness({ spendingLimits: false });
    const o = await open();
    await o.user.click(within(o.section).getByRole('button', { name: 'New limit' }));
    expect(
      [...field(o.section, 'What is limited').querySelectorAll('option')].map((e) => e.value)
    ).toEqual(['call_limit']);
    expect(o.section.textContent).not.toContain('Payment tools');
  });
});
