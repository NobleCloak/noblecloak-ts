// @vitest-environment jsdom
import { exportCedar } from '@noblecloak/policy-formats';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { ApprovalRequestController } from '../approvals-types.js';
import { otherViewOf, policyOf } from '../permissions-parse.js';
import { exportableOf } from '../permissions-roundtrip.js';
import type { PoliciesController } from '../permissions-types.js';
import {
  call,
  inProcessFetch,
  live,
  openApprovalIn,
  recorder,
  startHarness,
  until,
} from '../testing/approvals-harness.js';
import type { Harness } from '../testing/approvals-harness.js';
import { axe } from '../testing/axe.js';
import { rev22PolicyPage } from '../testing/rev22-policy-reader.js';
import { useApprovalRequest } from '../use-approval-request.js';
import { usePolicies } from '../use-policies.js';
import { ApprovalRequest } from './ApprovalRequest.js';
import { Permissions } from './Permissions.js';
import { PolicyEditor } from './PolicyEditor.js';
import { PolicySimulation } from './PolicySimulation.js';

/** Contract rev 23 on the real hooks over the mock: finished approvals, and policies the module shows and never writes. */
let h: Harness;
let mine: string;
let connect: string;
const TOOL = 'ext:rev23:react';

const data = async (response: Response): Promise<Record<string, unknown>> => {
  const body = (await response.json()) as { data: Record<string, unknown> };
  expect(response.ok, JSON.stringify(body)).toBe(true);
  return body.data;
};
const publish = async (token: string, body: unknown): Promise<string> => {
  const id = String((await data(await call(h.baseUrl, token, 'POST', '/v1/policies', body))).id);
  await data(await call(h.baseUrl, token, 'POST', `/v1/policies/${id}/publish`));
  return id;
};
const onTool = (subject: object, config: object): object => ({
  kind: 'tool_invocation',
  subjects: [subject],
  targets: { tools: [TOOL] },
  config,
});

beforeAll(async () => {
  h = await startHarness();
  await data(
    await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/tools', {
      tool_ref: TOOL,
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
    })
  );
  await publish(
    h.tokens.admin,
    onTool(
      { type: 'role', id: 'everyone' },
      {
        mode: 'ask',
        approval_view: {
          fields: [
            { path: '.card', level: 'mask', mask: { builtin: 'card_last4' } },
            { path: '.api_key', level: 'withhold', description: 'API key' },
          ],
        },
      }
    )
  );
  mine = await publish(
    h.tokens.member,
    onTool({ type: 'user', id: 'user_member' }, { mode: 'deny' })
  );
  connect = await publish(h.tokens.admin, {
    kind: 'availability',
    name: 'Who connects',
    subjects: [{ type: 'organization' }],
    config: { actions: ['connect'], providers: ['prov_1'], only: [{ role: 'finance' }] },
  });
});
afterAll(async () => {
  await h.stop();
});
afterEach(cleanup);

const fetchOf = () => recorder(inProcessFetch(h.mock)).fetch;

describe('a finished approval', () => {
  it('shows the arguments it kept and what was hidden, and no hidden value', async () => {
    const asked = await openApprovalIn(h.mock, h.tokens.creator, {
      tool: TOOL,
      arguments: { card: '4242424242424242', api_key: 'sk_live_1' },
    });
    await data(
      await call(h.baseUrl, h.tokens.creator, 'POST', `/v1/approvals/${asked.id}/withdraw`)
    );
    const options = {
      baseUrl: h.baseUrl,
      getToken: () => h.tokens.admin,
      fetch: fetchOf(),
    };
    function View() {
      const request: ApprovalRequestController = useApprovalRequest(asked.id, options);
      return <ApprovalRequest request={request} />;
    }
    const { container } = render(<View />);
    await waitFor(() => {
      expect(document.body.textContent).toContain('•••• 4242');
    });
    const text = document.body.textContent;
    expect(text).toContain('withdrawn');
    expect(text).toContain('.api_key: API key');
    expect(text).toContain('Fields the policy does not name are withheld.');
    expect(text).not.toContain('4242424242424242');
    expect(text).not.toContain('sk_live_1');
    expect(text).not.toContain('The arguments of this call are not shown.');
    // It says what the request showed, never that somebody saw it.
    expect(text).not.toMatch(/\b(saw|seen|viewed)\b/i);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('is read again when its card comes back after a decision, whose answer carried no arguments', async () => {
    const asked = await openApprovalIn(h.mock, h.tokens.creator, { arguments: { q: 'kept' } });
    const l = live({
      baseUrl: h.baseUrl,
      getToken: () => h.tokens.approver,
      fetch: fetchOf(),
      reconcileMs: 600_000,
    });
    try {
      const card = () => l.snapshot().details?.get(asked.id);
      await until(l.store, (s) => s.status === 'ready');
      l.store.readCard(asked.id);
      await until(l.store, () => card()?.status === 'loaded');
      expect((await l.store.deny(asked.id)).ok).toBe(true);
      expect(card()).toMatchObject({ status: 'resolved', approval: { state: 'rejected' } });
      expect(card()).not.toHaveProperty('arguments');
      // Still on screen, it is left as it is; back in History, it is read.
      l.store.readCard(asked.id);
      expect(card()?.status).toBe('resolved');
      l.store.releaseCard(asked.id);
      l.store.readCard(asked.id);
      await until(l.store, () => card()?.status === 'resolved' && 'arguments' in (card() ?? {}));
      expect(card()).toMatchObject({ arguments: { q: 'kept' } });
    } finally {
      l.close();
    }
  });
});

describe('policies the module shows and does not write', () => {
  const listed = async (query: string): Promise<unknown> =>
    (await call(h.baseUrl, h.tokens.admin, 'GET', `/v1/policies${query}`)).json();

  it('are read by the client of contract rev 22, in the list it asks for and in the one it does not', async () => {
    const page = rev22PolicyPage(await listed(''));
    expect(page).toContainEqual({ id: connect, kind: 'availability', kindKnown: false });
    // The list as that client asks for it holds no self policy, which it would take for the organisation's.
    expect(page?.map((p) => p.id)).not.toContain(mine);
    expect(rev22PolicyPage(await listed('?authority=self'))?.map((p) => p.id)).toContain(mine);
  });

  function View({ show }: { readonly show: (controller: PoliciesController) => React.ReactNode }) {
    return show(
      usePolicies({ baseUrl: h.baseUrl, getToken: () => h.tokens.admin, fetch: fetchOfOnce })
    );
  }
  let fetchOfOnce: typeof fetch;

  it('say who may connect, in their own section', async () => {
    fetchOfOnce = fetchOf();
    render(<View show={(controller) => <Permissions controller={controller} />} />);
    const heading = await screen.findByRole('heading', { name: 'Who may connect or attach' });
    const panel = heading.closest('section');
    if (panel === null) throw new Error('no panel');
    expect(await within(panel).findByText('Who connects')).toBeDefined();
    expect(panel.textContent).toMatch(
      /Only .*finance.* may connect to a provider\. Providers: prov_1\./
    );
    expect(document.body.textContent).not.toContain(mine);
  });

  it('say who is left out, of connecting and of attaching, and which tools it covers', async () => {
    const id = await publish(h.tokens.admin, {
      kind: 'availability',
      name: 'Not interns',
      subjects: [{ type: 'organization' }],
      targets: { tools: [TOOL] },
      config: { actions: ['connect', 'attach'], except: [{ role: 'interns' }] },
    });
    fetchOfOnce = fetchOf();
    render(<View show={(controller) => <Permissions controller={controller} />} />);
    const row = (await screen.findByText('Not interns')).closest('li');
    expect(row?.querySelector('p')?.textContent).toMatch(
      /^Everyone but .*interns.* may connect to a provider or attach a tool to an agent or a workflow\. Tools: ext:rev23:react\.$/
    );
    await data(await call(h.baseUrl, h.tokens.admin, 'POST', `/v1/policies/${id}/retire`));
  });

  it('are marked as not in force when never published, and not otherwise', async () => {
    const made = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      name: 'Only a plan',
      subjects: [{ type: 'organization' }],
      config: { actions: ['connect'], only: [{ role: 'finance' }] },
    });
    const id = String((await data(made)).id);
    fetchOfOnce = fetchOf();
    render(<View show={(controller) => <Permissions controller={controller} />} />);
    const row = (await screen.findByText('Only a plan')).closest('li');
    expect(row?.textContent).toMatch(/^Only a plan Draft, not in forceOnly .*finance.* may/);
    expect(screen.getByText('Who connects').closest('li')?.textContent).not.toContain('Draft');
    await call(h.baseUrl, h.tokens.admin, 'DELETE', `/v1/policies/${id}/draft`);
  });

  it('keep a self policy that a service lists off the grid, where it would conflict, and show it read-only', async () => {
    // A service that lists what it was not asked for: every list this store reads holds the self policy too.
    const rec = recorder(inProcessFetch(h.mock));
    const self = ((await listed('?authority=self')) as { data: unknown[] }).data;
    rec.intercept(async (c) => {
      if (c.method !== 'GET' || c.path !== '/v1/policies') return undefined;
      const kind = c.query.includes('kind=tool_invocation') ? '?kind=tool_invocation' : '';
      const page = (await listed(kind)) as { data: unknown[]; meta: unknown };
      return new Response(JSON.stringify({ ...page, data: [...page.data, ...self] }), {
        headers: { 'content-type': 'application/json' },
      });
    });
    fetchOfOnce = rec.fetch;
    let seen: PoliciesController | undefined;
    render(
      <View
        show={(controller) => {
          seen = controller;
          return <Permissions controller={controller} />;
        }}
      />
    );
    expect(await screen.findByText(/set for their own calls/)).toBeDefined();
    expect(seen?.policies.map((p) => p.id)).not.toContain(mine);
    expect(seen?.others.policies.map((o) => o.policy.id)).toContain(mine);
  });

  it.each([
    ['a self policy', () => mine, 'Only the person it holds can change it.'],
    ['an availability policy', () => connect, 'a policy of kind availability is not edited here'],
  ])('open %s with nothing to change it by, to an administrator', async (_what, id, why) => {
    fetchOfOnce = fetchOf();
    let seen: PoliciesController | undefined;
    render(
      <View
        show={(controller) => {
          seen = controller;
          return controller.status === 'ready' ? (
            <PolicyEditor controller={controller} policyId={id()} />
          ) : null;
        }}
      />
    );
    expect(await screen.findByText(new RegExp(why))).toBeDefined();
    // The administrator writes the organisation's policies on this same page.
    expect(seen?.authoring.readOnly).toBe(false);
    for (const name of [/^Save/, /^Publish/, /^Retire/, /^Discard/, /^Add/, /^Remove/])
      expect(screen.queryByRole('button', { name })).toBeNull();
    for (const box of screen.queryAllByRole('checkbox'))
      expect((box as HTMLInputElement).disabled).toBe(true);
    for (const box of screen.queryAllByRole('combobox'))
      expect((box as HTMLSelectElement).disabled).toBe(true);
    for (const box of screen.queryAllByRole('textbox'))
      expect((box as HTMLInputElement).readOnly).toBe(true);
  });

  it('refuse a write of a self policy without a request', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    fetchOfOnce = rec.fetch;
    let seen: PoliciesController | undefined;
    render(
      <View
        show={(controller) => {
          seen = controller;
          return null;
        }}
      />
    );
    await waitFor(() => {
      expect(seen?.status).toBe('ready');
    });
    const controller = seen as unknown as PoliciesController;
    const editor = controller.editor(mine);
    const stop = editor.subscribe(() => undefined);
    await waitFor(() => {
      expect(editor.getSnapshot().status).toBe('ready');
    });
    editor.setMode('ask');
    const refusal = { ok: false, error: { kind: 'precondition', code: 'authority_not_editable' } };
    expect(await editor.save()).toMatchObject(refusal);
    const current = editor.getSnapshot().current;
    if (current === undefined) throw new Error('not read');
    expect(await controller.publish(mine, current)).toMatchObject(refusal);
    const imported = {
      kind: 'tool_invocation',
      subjects: current.subjects,
      targets: current.targets ?? 'all',
      config: { mode: 'ask' },
    };
    const save = { origin: { format: 'cedar' }, id: mine, seen: current } as never;
    expect(await controller.saveImported(imported, save)).toMatchObject(refusal);
    expect(rec.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(seen?.authoring.readOnly).toBe(false);
    stop();
  });

  it('keep the pending draft of either out of the Drafts tray, and refuse to discard a self policy’s', async () => {
    const target = { type: 'user', id: 'user_member' };
    await data(
      await call(h.baseUrl, h.tokens.member, 'PUT', `/v1/policies/${mine}`, {
        ...onTool(target, { mode: 'ask' }),
      })
    );
    await data(
      await call(h.baseUrl, h.tokens.admin, 'PUT', `/v1/policies/${connect}`, {
        kind: 'availability',
        subjects: [{ type: 'organization' }],
        config: { actions: ['connect'], except: [{ role: 'interns' }] },
      })
    );
    const rec = recorder(inProcessFetch(h.mock));
    fetchOfOnce = rec.fetch;
    let seen: PoliciesController | undefined;
    render(
      <View
        show={(controller) => {
          seen = controller;
          return null;
        }}
      />
    );
    await waitFor(() => {
      expect(seen?.status).toBe('ready');
    });
    const controller = seen as unknown as PoliciesController;
    for (const id of [mine, connect]) {
      const editor = controller.editor(id);
      const stop = editor.subscribe(() => undefined);
      await waitFor(() => {
        expect(editor.getSnapshot().pendingDraft?.state).toBe('draft');
      });
      stop();
    }
    expect(seen?.drafts).toEqual([]);
    expect(await controller.discardDraft(mine)).toMatchObject({
      ok: false,
      error: { kind: 'precondition', code: 'authority_not_editable' },
    });
    expect(rec.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('are said to be such in the row of an import that names its author alone, and no more is sent', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    const member = h.tokens.member;
    const row = (tool: string, name: string) => ({
      name,
      kind: 'tool_invocation',
      subjects: [{ type: 'user', id: 'user_member' }],
      targets: { tools: [tool] },
      config: { mode: 'deny' },
    });
    const file = exportCedar(
      [
        { id: 'p1', version: 1, ...row('ext:rev23:import-1', 'First') },
        { id: 'p2', version: 1, ...row('ext:rev23:import-2', 'Second') },
      ] as never,
      {}
    ).text;
    function Importing() {
      const controller = usePolicies({
        baseUrl: h.baseUrl,
        getToken: () => member,
        fetch: rec.fetch,
      });
      return (
        <Permissions
          controller={controller}
          roundTrip={{
            formats: () => import('@noblecloak/policy-formats'),
            loadImporter: () => import('@noblecloak/policy-formats/import'),
            cedar: () => import('@cedar-policy/cedar-wasm/nodejs'),
          }}
        />
      );
    }
    const { container } = render(<Importing />);
    const { userEvent } = await import('@testing-library/user-event');
    await userEvent.click(await screen.findByRole('textbox', { name: 'Or paste a file' }));
    await userEvent.paste(file);
    await userEvent.click(screen.getByRole('button', { name: 'Read the file' }));
    await userEvent.click(await screen.findByRole('button', { name: /^Save every change/ }));
    const alert = await screen.findByText(/saved this as a rule for your own calls only/);
    expect(alert.textContent).toMatch(/It is draft \S+: it is not in force/);
    // One was sent. The answer said that the person is no administrator, so the second is refused here.
    expect(await screen.findByText('Policies cannot be authored here.')).toBeDefined();
    expect(rec.count('POST', /^\/v1\/policies$/)).toBe(1);
    expect(container.textContent).not.toContain('Saved as draft');
    expect(screen.queryByRole('button', { name: /^Save (First|Second)/ })).toBeNull();
  });

  it('report a policy that the service made the writer’s own as no success, and leave it out of the drafts', async () => {
    const asMember = h.tokens.member;
    const options = { baseUrl: h.baseUrl, getToken: () => asMember, fetch: fetchOf() };
    let seen: PoliciesController | undefined;
    function Member() {
      seen = usePolicies(options);
      return null;
    }
    render(<Member />);
    await waitFor(() => {
      expect(seen?.status).toBe('ready');
    });
    const made = await seen?.create({
      kind: 'tool_invocation',
      subjects: [{ type: 'user', id: 'user_member' }],
      targets: ['ext:rev23:not-there-yet'],
      config: { mode: 'deny' },
    });
    expect(made).toMatchObject({
      ok: false,
      error: { kind: 'forbidden', code: 'written_as_own_rule' },
    });
    const id = made?.ok === false && made.error.kind === 'forbidden' ? made.error.policyId : '';
    const stored = await call(h.baseUrl, asMember, 'GET', `/v1/policies/${String(id)}`);
    expect(await data(stored)).toMatchObject({ state: 'draft', authority: 'self' });
    await waitFor(() => {
      expect(seen?.authoring).toMatchObject({ readOnly: true, reason: 'forbidden' });
    });
    expect(seen?.drafts).toEqual([]);
  });

  it('name a person’s own rule as such in what a simulation considered', async () => {
    fetchOfOnce = fetchOf();
    const asMember = h.tokens.member;
    function Mine() {
      const controller = usePolicies({
        baseUrl: h.baseUrl,
        getToken: () => asMember,
        fetch: fetchOfOnce,
      });
      return <PolicySimulation controller={controller} policyId={mine} />;
    }
    const { container } = render(<Mine />);
    const tool = await waitFor(() => {
      const found = container.querySelector('select');
      if (found === null || found.options.length === 0) throw new Error('no tools yet');
      return found;
    });
    const { userEvent } = await import('@testing-library/user-event');
    await userEvent.selectOptions(tool, TOOL);
    await userEvent.click(screen.getByRole('button', { name: /simulate|run/i }));
    expect(await screen.findByText(/their own rule/)).toBeDefined();
  });
});

describe('what an export is given', () => {
  const calls = {
    id: 'p',
    version: 1,
    source: 'authored',
    kind: 'tool_invocation',
    subjects: [{ type: 'user', id: 'u' }],
    targets: { tools: 'all' },
    config: { mode: 'deny' },
  };
  it('says whose policy it is, so that the converter keeps a person’s own rule out', () => {
    const self = policyOf({ ...calls, authority: 'self' });
    const plain = policyOf(calls);
    if (self === undefined || plain === undefined) throw new Error('not read');
    expect(exportableOf(self)).toMatchObject({ id: 'p', authority: 'self' });
    expect(exportableOf(plain)).not.toHaveProperty('authority');
  });
});

describe('a spending limit', () => {
  it('is listed with the limits, in words', async () => {
    const fetchNow = fetchOf();
    function View() {
      const controller = usePolicies({
        baseUrl: h.baseUrl,
        getToken: () => h.tokens.admin,
        fetch: fetchNow,
      });
      return <Permissions controller={controller} />;
    }
    render(<View />);
    const row = (await screen.findByText('Refund cap')).closest('li');
    expect(row?.closest('section')?.querySelector('h3')?.textContent).toBe('Limits');
    expect(row?.textContent).toContain('together: $5,000 a day');
    expect(row?.textContent).not.toContain('cannot evaluate');
  });

  it('is read without an error by the client of contract rev 22, which knows the kind', async () => {
    const page = rev22PolicyPage(
      await (await call(h.baseUrl, h.tokens.admin, 'GET', '/v1/policies')).json()
    );
    expect(page).toContainEqual({ id: 'pol_refund_cap', kind: 'spending', kindKnown: true });
  });
});

describe('a call limit', () => {
  const nightly = { type: 'service', id: 'sp_nightly' };
  let everyone: string;
  let refunds: string;
  beforeAll(async () => {
    everyone = await publish(h.tokens.admin, {
      kind: 'call_limit',
      name: 'The usual limit',
      subjects: [{ type: 'organization' }],
      config: { calls: 500, per: 'minute', except: [nightly] },
    });
    refunds = await publish(h.tokens.admin, {
      kind: 'call_limit',
      name: 'Refunds',
      subjects: [{ type: 'role', id: 'everyone' }, nightly],
      targets: { tools: [TOOL] },
      config: { calls: 1, per: 'hour' },
    });
  });
  afterAll(async () => {
    for (const id of [everyone, refunds])
      await data(await call(h.baseUrl, h.tokens.admin, 'POST', `/v1/policies/${id}/retire`));
  });

  let fetchNow: typeof fetch;
  function View({ show }: { readonly show: (controller: PoliciesController) => React.ReactNode }) {
    return show(
      usePolicies({ baseUrl: h.baseUrl, getToken: () => h.tokens.admin, fetch: fetchNow })
    );
  }
  const label = (subject: { readonly id?: string }): string | undefined =>
    subject.id === nightly.id ? 'Nightly sync' : undefined;

  it('is listed with the limits, in one sentence', async () => {
    fetchNow = fetchOf();
    let seen: PoliciesController | undefined;
    render(
      <View
        show={(controller) => {
          seen = controller;
          return <Permissions controller={controller} subjectLabel={label} />;
        }}
      />
    );
    const usual = (await screen.findByText('The usual limit')).closest('li');
    expect(usual?.querySelector('p')?.textContent).toBe(
      'Everyone: 500 calls a minute, all tools, except Nightly sync (service sp_nightly)'
    );
    expect(screen.getByText('Refunds').closest('li')?.querySelector('p')?.textContent).toBe(
      'Everyone, Nightly sync (service sp_nightly): 1 call an hour, tools ext:rev23:react'
    );
    expect(usual?.closest('section')?.querySelector('h3')?.textContent).toBe('Limits');
    expect(seen?.policies.map((p) => p.id)).not.toContain(everyone);
    expect(seen?.policies.map((p) => p.id)).not.toContain(refunds);
    expect(seen?.others.policies.find((o) => o.policy.id === everyone)?.policy.kindKnown).toBe(
      true
    );
  });

  it('says which of its tools the service does not enforce it on', async () => {
    const gone = 'ext:rev23:gone';
    const id = await publish(h.tokens.admin, {
      kind: 'call_limit',
      name: 'Partly held',
      subjects: [{ type: 'organization' }],
      targets: { tools: [TOOL, gone] },
      config: { calls: 20, per: 'hour' },
    });
    try {
      fetchNow = fetchOf();
      render(<View show={(controller) => <Permissions controller={controller} />} />);
      const row = (await screen.findByText('Partly held')).closest('li');
      expect([...(row?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
        `Everyone: 20 calls an hour, tools ${TOOL}, ${gone}`,
        `not enforced: ${gone}`,
      ]);
    } finally {
      await data(await call(h.baseUrl, h.tokens.admin, 'POST', `/v1/policies/${id}/retire`));
    }
  });

  it('is read without an error by the client of contract rev 22', async () => {
    const page = rev22PolicyPage(
      await (await call(h.baseUrl, h.tokens.admin, 'GET', '/v1/policies')).json()
    );
    expect(page).toContainEqual({ id: everyone, kind: 'call_limit', kindKnown: false });
  });

  it('keeps its pending draft out of the Drafts tray, and the editor changes nothing of it', async () => {
    await data(
      await call(h.baseUrl, h.tokens.admin, 'PUT', `/v1/policies/${everyone}`, {
        kind: 'call_limit',
        name: 'The usual limit',
        subjects: [{ type: 'organization' }],
        config: { calls: 300, per: 'minute' },
      })
    );
    fetchNow = fetchOf();
    let seen: PoliciesController | undefined;
    render(
      <View
        show={(controller) => {
          seen = controller;
          return controller.status === 'ready' ? (
            <PolicyEditor controller={controller} policyId={everyone} />
          ) : null;
        }}
      />
    );
    expect(await screen.findByText(/a policy of kind call_limit is not edited here/)).toBeDefined();
    expect(seen?.drafts).toEqual([]);
    for (const name of [/^Save/, /^Publish/, /^Retire/, /^Discard/])
      expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('is not put in words where any part of it is not the contract’s shape', () => {
    const base = {
      id: 'p',
      version: 1,
      source: 'authored',
      kind: 'call_limit',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
    };
    const viewOf = (over: object): unknown => {
      const policy = policyOf({ ...base, ...over });
      return policy === undefined ? undefined : otherViewOf(policy);
    };
    expect(viewOf({ config: { calls: 5, per: 'day', except: [nightly] } })).toEqual({
      kind: 'call_limit',
      calls: 5,
      per: 'day',
      except: [nightly],
    });
    for (const config of [
      { per: 'day' },
      { calls: 0, per: 'day' },
      { calls: 1.5, per: 'day' },
      { calls: '5', per: 'day' },
      { calls: 5 },
      { calls: 5, per: 'week' },
      { calls: 5, per: 'day', except: [] },
      { calls: 5, per: 'day', except: 'all' },
      { calls: 5, per: 'day', except: [{ id: 'x' }] },
      { calls: 5, per: 'day', burst: 9 },
    ])
      expect(viewOf({ config }), JSON.stringify(config)).toEqual({ kind: 'opaque' });
    // A limit whose tools the service did not say is not said to be on all of them.
    expect(viewOf({ targets: undefined, config: { calls: 5, per: 'day' } })).toEqual({
      kind: 'opaque',
    });
  });
});

describe('an availability policy the module cannot read in full', () => {
  const base = {
    id: 'p',
    version: 1,
    source: 'authored',
    kind: 'availability',
    subjects: [{ type: 'organization' }],
    targets: { tools: 'all' },
  };
  it('is not put in words', () => {
    const viewOf = (config: object): unknown => {
      const policy = policyOf({ ...base, config });
      return policy === undefined ? undefined : otherViewOf(policy);
    };
    const only = [{ role: 'finance' }];
    expect(viewOf({ actions: ['attach'], except: [{ user: 'u' }] })).toEqual({
      kind: 'availability',
      actions: ['attach'],
      list: 'except',
      people: [{ user: 'u' }],
    });
    for (const config of [
      { actions: ['connect'] },
      { actions: ['connect'], only, except: only },
      { actions: ['connect'], only: [] },
      { actions: ['connect'], only: [{ role: 'finance', when: [] }] },
      { actions: ['connect'], only: [{ team: 't' }] },
      { actions: [], only },
      { actions: ['connect'], only, providers: 'all' },
      { actions: ['connect'], only, until: '2027-01-01' },
    ])
      expect(viewOf(config), JSON.stringify(config)).toEqual({ kind: 'opaque' });
  });

  it('is opaque, and so not editable, where its authority is one the module does not know', () => {
    const policy = policyOf({ ...base, authority: { team: 't' }, config: {} });
    expect(policy?.authority).toBe('{"team":"t"}');
    expect(policy === undefined ? undefined : otherViewOf(policy)).toEqual({ kind: 'opaque' });
  });
});
