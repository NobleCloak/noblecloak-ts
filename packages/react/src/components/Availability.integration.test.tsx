// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PoliciesController } from '../permissions-types.js';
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
import { Permissions } from './Permissions.js';

/** "Who may connect or attach" on the real hook over the contract's mock. */
let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  cleanup();
  await h.stop();
});

let seen: PoliciesController | undefined;
function Probe(props: { readonly rec: Recorder; readonly readOnly?: boolean }) {
  const controller = usePolicies({
    baseUrl: h.baseUrl,
    getToken: () => h.tokens.admin,
    fetch: props.rec.fetch,
    ...(props.readOnly === true ? { readOnly: true } : {}),
  });
  seen = controller;
  return <Permissions controller={controller} />;
}

async function open(readOnly = false) {
  const rec = recorder(inProcessFetch(h.mock));
  const view = render(<Probe rec={rec} readOnly={readOnly} />);
  const section = await waitFor(() => {
    const heading = [...document.querySelectorAll('h3')].find(
      (e) => e.textContent === 'Who may connect or attach'
    );
    const found = heading?.closest('section');
    if (found === null || found === undefined) throw new Error('no section');
    expect(seen?.builtInTools).toBeDefined();
    expect(seen?.others.status).toBe('ready');
    return found;
  });
  return { rec, section, user: userEvent.setup(), unmount: view.unmount };
}

const form = (section: HTMLElement): HTMLElement => {
  const found = section.querySelector('.nc-perm-form');
  if (!(found instanceof HTMLElement)) throw new Error('no form');
  return found;
};
const sentence = (section: HTMLElement): string =>
  form(section).querySelector('.nc-perm-sentence')?.textContent ?? '';
const posted = (rec: Recorder): unknown =>
  rec.calls.find((c) => c.method === 'POST' && c.path === '/v1/policies')?.body;

describe('who may connect or attach', { timeout: 30_000 }, () => {
  it('writes who may connect, naming no tool, and says the same after a reload', async () => {
    const o = await open();
    const user = o.user;
    await user.click(within(o.section).getByRole('button', { name: 'New restriction' }));
    const f = () => within(form(o.section));
    await user.click(f().getByRole('button', { name: 'Save and publish' }));
    expect(form(o.section).textContent).toContain('Choose connecting, attaching, or both.');
    expect(form(o.section).textContent).toContain('Choose who may.');
    expect(posted(o.rec)).toBeUndefined();

    await user.click(f().getByRole('checkbox', { name: 'connect to a provider' }));
    await user.selectOptions(f().getByLabelText('Which providers'), 'named');
    await user.type(f().getByLabelText('Another provider reference'), 'prov_9');
    await user.click(f().getByRole('button', { name: 'Add provider' }));
    await user.selectOptions(f().getByLabelText('Who may'), 'only');
    // A reference typed and not added is never left out without saying so.
    await user.type(f().getByLabelText('Another provider reference'), 'prov_10');
    await user.click(f().getByRole('button', { name: 'Save draft' }));
    expect(form(o.section).textContent).toContain('Add this provider, or clear it.');
    expect(posted(o.rec)).toBeUndefined();
    await user.clear(f().getByLabelText('Another provider reference'));
    await user.selectOptions(f().getByLabelText('People: kind of caller'), 'user');
    await user.type(f().getByLabelText('People: id'), 'user_a');
    await user.click(f().getByRole('button', { name: 'Add to People' }));
    await user.type(f().getByLabelText('Name (optional)'), 'Who connects');
    const said = sentence(o.section);
    expect(said).toBe('Only user user_a may connect to a provider. Providers: prov_9.');
    expect((await axe(form(o.section))).violations).toEqual([]);
    await user.click(f().getByRole('button', { name: 'Save and publish' }));
    await waitFor(() => {
      expect(o.section.textContent).toContain('Published Who connects.');
    });
    expect(posted(o.rec)).toEqual({
      kind: 'availability',
      name: 'Who connects',
      subjects: [{ type: 'organization' }],
      config: { actions: ['connect'], providers: ['prov_9'], only: [{ user: 'user_a' }] },
    });
    // It is not repeated among the other policies.
    expect(screen.getByText('Other policies').closest('section')?.textContent).not.toContain(
      'Who connects'
    );
    o.unmount();
    const again = await open();
    expect(within(again.section).getByText('Who connects').closest('li')?.textContent).toContain(
      said
    );
  });

  it('writes who may not attach which tools, edits it, and publishes the edit', async () => {
    const made = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      name: 'Not interns',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
      config: { actions: ['attach'], except: [{ role: 'member' }] },
    });
    expect(made.status).toBe(201);
    const o = await open();
    const user = o.user;
    await user.click(within(o.section).getByRole('button', { name: 'Edit Not interns' }));
    await waitFor(() => form(o.section));
    const f = () => within(form(o.section));
    await user.selectOptions(f().getByLabelText('Which tools'), 'named');
    await user.click(f().getByRole('checkbox', { name: 'mcp:stripe:create_refund' }));
    const said = sentence(o.section);
    expect(said).toContain('Everyone but role member may attach a tool');
    expect(said).toContain('Tools: mcp:stripe:create_refund.');
    await user.click(f().getByRole('button', { name: 'Save and publish' }));
    await waitFor(() => {
      expect(o.section.textContent).toContain('Published Not interns.');
    });
    expect(o.rec.calls.find((c) => c.method === 'PUT')?.body).toEqual({
      kind: 'availability',
      name: 'Not interns',
      subjects: [{ type: 'organization' }],
      targets: { tools: ['mcp:stripe:create_refund'] },
      config: { actions: ['attach'], except: [{ role: 'member' }] },
    });
    expect(
      within(o.section).getByText('Not interns').closest('li')?.querySelector('p')?.textContent
    ).toBe(said);
  });

  it('keeps the named providers and people when only the name is changed', async () => {
    const config = { actions: ['connect'], providers: ['prov_gone'], only: [{ user: 'user_a' }] };
    const made = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      name: 'Gone',
      subjects: [{ type: 'organization' }],
      config,
    });
    expect(made.status).toBe(201);
    const o = await open();
    await o.user.click(within(o.section).getByRole('button', { name: 'Edit Gone' }));
    await waitFor(() => form(o.section));
    const f = () => within(form(o.section));
    await o.user.type(f().getByLabelText('Name (optional)'), ' still');
    await o.user.click(f().getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(o.section.querySelector('.nc-perm-form')).toBeNull();
    });
    expect(o.rec.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      name: 'Gone still',
      config,
    });
  });

  it('shows as sent a policy with an action it does not know, tools and all, and offers no edit', async () => {
    const made = await call(h.baseUrl, h.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      name: 'Newer',
      subjects: [{ type: 'organization' }],
      config: { actions: ['connect'], only: [{ role: 'finance' }] },
    });
    expect(made.status).toBe(201);
    const real = inProcessFetch(h.mock);
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || c.path !== '/v1/policies') return undefined;
      const body = (await (await real(request)).json()) as {
        data: { name?: string; targets?: unknown; config: Record<string, unknown> }[];
      };
      for (const policy of body.data)
        if (policy.name === 'Newer') {
          policy.config.actions = ['connect', 'share'];
          policy.targets = { tools: ['mcp:stripe:create_refund'] };
        }
      return jsonResponse(body);
    });
    render(<Probe rec={rec} />);
    const found = await waitFor(() => {
      const li = [...document.querySelectorAll('li')].find(
        (e) => e.querySelector('strong')?.textContent === 'Newer'
      );
      if (li === undefined) throw new Error('no row');
      return li;
    });
    expect(found.textContent).toContain('holds something this version cannot read');
    expect(found.textContent).toContain('"share"');
    expect(found.textContent).toContain('mcp:stripe:create_refund');
    expect(within(found).queryByRole('button', { name: /^Edit|^Publish/ })).toBeNull();
  });

  it('is read-only where authoring is off', async () => {
    const o = await open(true);
    expect(within(o.section).queryByRole('button')).toBeNull();
  });
});
