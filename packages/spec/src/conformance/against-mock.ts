/** Runs the suite against an in-process mock: the `conformance:mock` verification. */
import {
  MOCK_MODULE_ORIGIN,
  MOCK_REVERSIBLE_TOOL_REF,
  RESERVED_TOOL_PREFIX,
  RETIRED_OWNED_SERVICE_SUB,
  SYSTEM_TOOL_REFS,
  TOOL_REF_IN_USE,
} from '../mock/app.js';
import { startMock } from '../mock/serve.js';
import type { RunningMock } from '../mock/serve.js';
import type { MockOptions } from '../mock/app.js';
import type { Break } from '../mock/breaks.js';
import { loadSpec } from '../spec/load.js';
import type { JsonObject } from '../spec/load.js';
import { PUBLIC_SOURCE } from '../spec/paths.js';
import { runConformance } from './run.js';
import { loadScenarios } from './scenarios.js';
import type { Report, Scenario, Target } from './types.js';

export interface MockRun {
  readonly deployment: 'hosted' | 'edge';
  /** The document the mock serves and the run checks against. Defaults to this package's (`openapi.public.yaml`). */
  readonly spec?: JsonObject;
  /** The scenarios to run. Defaults to this package's (`scenarios/`). */
  readonly scenarios?: readonly Scenario[];
  /** Mock options for a deployment that extends the document (see `MockOptions.extendHandle`). */
  readonly mock?: Pick<MockOptions, 'extendHandle'>;
  /**
   * Fail a response member the document does not declare (`Target.rejectUndeclared`). Defaults to true: the
   * document is the contract.
   */
  readonly rejectUndeclared?: boolean;
  readonly breaks?: readonly Break[];
  /** Serve and advertise only these families (the floor is always served). */
  readonly advertise?: readonly string[];
  /** The batch limits the mock advertises and enforces from the start (and after a control reset). */
  readonly limits?: {
    readonly decisions?: number;
    readonly records?: number;
    readonly resolutions?: number;
  };
  /**
   * What a deployment restricts, as the `nc-mock` flags say it (`--approval-arguments-max-bytes`,
   * `--deliveries`, `--restrict-tool-registration`, `--max-body-bytes`, `--resolutions`; `restrictPolicyTargets`, rev 18's
   * `proposals`, rev 19's `quorum`, rev 20's `conflictApprovalId`, rev 21's `tags`, `owned` and `names`, rev 22's
   * `argumentViews`, `openerView` and `factsWildcard` and rev 23's `argumentsKept`, `selfTightening`, `availability`,
   * `callLimits`, `spendingLimits`, `builtInTools`, `rev23Members`, `edgeUserLinks` and rev 24's `undoOf` have no flag). Every
   * run is given the administrator's token, as a real run is by `--admin-token`.
   */
  readonly restrictions?: Pick<
    MockOptions,
    | 'approvalArgumentsMaxBytes'
    | 'deliveries'
    | 'restrictToolRegistration'
    | 'maxBodyBytes'
    | 'resolutions'
    | 'approverSurfaceClient'
    | 'connectionRegistration'
    | 'connectionTransports'
    | 'restrictPolicyTargets'
    | 'proposals'
    | 'quorum'
    | 'conflictApprovalId'
    | 'tags'
    | 'owned'
    | 'names'
    | 'argumentViews'
    | 'openerView'
    | 'undoOf'
    | 'factsWildcard'
    | 'argumentsKept'
    | 'selfTightening'
    | 'availability'
    | 'callLimits'
    | 'spendingLimits'
    | 'builtInTools'
    | 'rev23Members'
    | 'edgeUserLinks'
  >;
  /** Serve every echoed continuation with its object members in reverse order (same value, other bytes). */
  readonly reorderContinuation?: boolean;
  /** Members merged into the `data` of every `GET /v1/capabilities` answer, to run as a deployment that says more. */
  readonly capabilities?: Readonly<Record<string, unknown>>;
  /** Run only the scenarios with these ids (see `RunOptions.only`); every scenario when absent. */
  readonly only?: readonly string[];
}

/** The fixtures the mock exposes. */
export const MOCK_FIXTURES = {
  proxied_tool: 'mcp:tracker:create_issue',
  allow_tool: 'mcp:tracker:search',
  deny_tool: 'mcp:crm:delete_account',
  default_tool: 'mcp:tracker:list_labels',
  reserved_tool_ref: `${RESERVED_TOOL_PREFIX}conformance`,
  system_tool_ref: SYSTEM_TOOL_REFS[0] ?? 'system:whoami',
  tool_ref_in_use: TOOL_REF_IN_USE,
  // Its matching stored policy (pol_default) is `ask` and states `on_deny: resume`.
  on_deny_tool_ref: 'mcp:tracker:create_issue',
  // Its matching stored policy (pol_silent) is `ask` and states no `on_deny`.
  on_deny_silent_tool_ref: 'mcp:tracker:add_comment',
  // Rev 11: the role the mock's administrator token holds (see POLICY_ADMIN_ROLE in app.ts).
  admin_role: 'policy_admin',
  // Rev 11: every server the mock connects to offers the same two tools (see CANNED_TOOLS in app.ts).
  connection_server_url: 'https://tools.mock.test/mcp',
  // Rev 11: on the browser-module origin the mock admits as a return_to.
  oauth_return_to: `${MOCK_MODULE_ORIGIN}/connections/return`,
} as const;

/** A deployment that restricts everything the capabilities can say it restricts. */
export const RESTRICTED_RUN: MockRun = {
  deployment: 'hosted',
  restrictions: {
    approvalArgumentsMaxBytes: 512,
    deliveries: ['pull', 'held'],
    restrictToolRegistration: true,
    resolutions: ['approved', 'rejected'],
    // Rev 11: as the hosted deployment registers connections, and one transport.
    connectionRegistration: { owner_kinds: ['org'], who: 'administrators' },
    connectionTransports: ['mcp'],
  },
};

/** A deployment that serves approvals and no runs: every family but `runs`. */
export const NO_RUNS_RUN: MockRun = {
  deployment: 'hosted',
  advertise: [
    'approvals',
    'webhooks',
    'origins',
    'policies',
    'agents',
    'principals',
    'connections',
    'records.checkpoints',
    'records.chain',
    'evidence',
  ],
};

/**
 * Opens one pending approval as `token` on an organisation tool `toolRef` it registers as the administrator, and moves
 * its expiry past any clock a run advances, so it is still pending when a scenario reads it. Undefined where the mock
 * serves no approvals.
 */
async function openSeededApproval(
  mock: RunningMock,
  token: string,
  toolRef: string
): Promise<string | undefined> {
  const tokens = await mock.tokens();
  const send = (as: string, path: string, body: unknown): Promise<Response> =>
    fetch(`${mock.baseUrl}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const registered = await send(tokens.admin, '/v1/tools', {
    tool_ref: toolRef,
    transport: 'external',
    input_schema: { type: 'object' },
    side_effect_level: 'write',
    owner_kind: 'org',
  });
  if (registered.status !== 201) return undefined;
  const opened = await send(token, '/v1/approvals', {
    action: { tool_ref: toolRef, arguments: { seeded: true } },
    continuation: { kind: 'langgraph', delivery: 'pull' },
  });
  if (opened.status !== 201) return undefined;
  const id = ((await opened.json()) as { data: { id: string } }).data.id;
  const obligation = mock.state.obligations.get(id);
  if (obligation !== undefined) obligation.expiresAt = new Date('9999-12-31T00:00:00Z');
  return id;
}

/**
 * Rev 21: what an operator does before passing `--approver-owned-approval-id`, done against the mock: the service
 * principal the `approver` user created opens one approval. Returns its id, or undefined where the mock serves no
 * approvals.
 */
export async function seedApproverOwnedApproval(mock: RunningMock): Promise<string | undefined> {
  const tokens = await mock.tokens();
  return openSeededApproval(mock, tokens.approver_owned_service, 'ext:mock:approver-owned');
}

/**
 * Rev 23: what an operator passes as `--built-in-tool-id` and `--over-limit-approval-id`, read from what the mock seeds:
 * its built-in tool, and its pending approval that carries `over_limits`. A mock without either leaves it unset.
 */
export async function seededSpendingFixtures(
  mock: RunningMock
): Promise<{ built_in_tool_id?: string; over_limit_approval_id?: string }> {
  const tokens = await mock.tokens();
  const read = async (path: string): Promise<unknown> => {
    const response = await fetch(`${mock.baseUrl}${path}`, {
      headers: { authorization: `Bearer ${tokens.approver}` },
    });
    return ((await response.json()) as { data?: unknown }).data;
  };
  // A broken mock may answer anything here: whatever is no list leaves the fixture unset.
  const rows = async (path: string): Promise<Record<string, unknown>[]> => {
    const data = await read(path);
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  };
  // The tool that says it is built in, else the one that only `include=built_in` adds: a broken mock that leaves the
  // marker off, or lists the tool unasked, still names it.
  const plain = new Set((await rows('/v1/tools?limit=200')).map((tool) => tool.id));
  const included = await rows('/v1/tools?include=built_in&limit=200');
  const builtIn =
    included.find((tool) => tool.built_in === true) ?? included.find((tool) => !plain.has(tool.id));
  // Found by the single read of each, so that a broken mock whose list names no limit still has the fixture.
  let over: Record<string, unknown> | undefined;
  for (const row of await rows('/v1/approvals?state=pending&limit=200')) {
    const single = (await read(`/v1/approvals/${String(row.id)}`)) as
      Record<string, unknown> | undefined;
    if (single?.over_limits === undefined) continue;
    over = single;
    break;
  }
  return {
    ...(builtIn === undefined ? {} : { built_in_tool_id: String(builtIn.id) }),
    ...(over === undefined ? {} : { over_limit_approval_id: String(over.id) }),
  };
}

/** Rev 21: both owned-approval fixtures of a mock run, seeded (see the two seed functions). */
export async function seedOwnedFixtures(
  mock: RunningMock
): Promise<{ revoked_owned_approval_id?: string; approver_owned_approval_id?: string }> {
  const revoked = await seedRevokedOwnedApproval(mock);
  const approverOwned = await seedApproverOwnedApproval(mock);
  return {
    ...(revoked === undefined ? {} : { revoked_owned_approval_id: revoked }),
    ...(approverOwned === undefined ? {} : { approver_owned_approval_id: approverOwned }),
  };
}

/**
 * Rev 21: what an operator does before passing `--revoked-owned-approval-id`, done against the mock. The mock's second
 * service principal that `service_owner` created opens one approval, and is then retired through mock control (revoked
 * for the rest of the mock's life, so the reset after a control scenario does not bring it back). The approval's expiry
 * is moved past any clock a run advances, so it is still pending when the scenario reads it. Returns its id, or
 * undefined where the mock serves no approvals.
 */
export async function seedRevokedOwnedApproval(mock: RunningMock): Promise<string | undefined> {
  const tokens = await mock.tokens();
  const id = await openSeededApproval(mock, tokens.retired_owned_service, 'ext:mock:revoked-owned');
  if (id === undefined) return undefined;
  const retired = await fetch(`${mock.baseUrl}/__mock/control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ retire_service_principal: RETIRED_OWNED_SERVICE_SUB }),
  });
  if (!retired.ok)
    throw new Error(`retiring the owned service principal: ${String(retired.status)}`);
  return id;
}

/**
 * Rev 24: what an operator does before passing `--reversible-approval-id`, done against the mock: the `creator_user`
 * user's approval of the tool whose reversal the mock knows (`MockOptions.reversals`) is approved and used. Returns its
 * id, or undefined where the mock serves no approvals.
 */
export async function seedReversibleApproval(mock: RunningMock): Promise<string | undefined> {
  const tokens = await mock.tokens();
  const id = await openSeededApproval(mock, tokens.creator_user, MOCK_REVERSIBLE_TOOL_REF);
  if (id === undefined) return undefined;
  const headers = (token: string): Record<string, string> => ({
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  });
  const read = async (token: string, path: string): Promise<Record<string, unknown>> => {
    const response = await fetch(`${mock.baseUrl}${path}`, { headers: headers(token) });
    return ((await response.json()) as { data?: Record<string, unknown> }).data ?? {};
  };
  const post = (token: string, path: string, body: unknown): Promise<Response> =>
    fetch(`${mock.baseUrl}${path}`, {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify(body),
    });
  const approval = await read(tokens.approver, `/v1/approvals/${id}`);
  await post(tokens.approver, `/v1/approvals/${id}/approve`, {
    expected_action_digest: approval.action_digest,
  });
  const resumption = await read(tokens.creator_user, `/v1/approvals/${id}/resumption`);
  const consumed = await post(tokens.creator_user, `/v1/approvals/${id}/consume`, {
    resume_token: resumption.resume_token,
    action: { tool_ref: MOCK_REVERSIBLE_TOOL_REF, arguments: { seeded: true } },
  });
  // A broken mock may refuse a step: the fixture is then left unset, and its scenario skipped.
  return consumed.ok ? id : undefined;
}

/** Starts a mock with `run.breaks` flipped, runs the suite against it and stops it. */
export async function runAgainstMock(run: MockRun): Promise<Report> {
  const spec = run.spec ?? loadSpec(PUBLIC_SOURCE());
  const mock = await startMock({
    deployment: run.deployment,
    spec,
    ...(run.mock?.extendHandle === undefined ? {} : { extendHandle: run.mock.extendHandle }),
    breaks: new Set(run.breaks ?? []),
    ...(run.advertise === undefined ? {} : { advertise: run.advertise }),
    ...(run.limits === undefined ? {} : { limits: run.limits }),
    ...(run.restrictions ?? {}),
    ...(run.reorderContinuation === true ? { reorderContinuation: true } : {}),
    control: true,
  });
  try {
    const tokens = await mock.tokens();
    const ownedFixtures = await seedOwnedFixtures(mock);
    const spendingFixtures = await seededSpendingFixtures(mock);
    const reversible = await seedReversibleApproval(mock);
    const target: Target = {
      baseUrl: mock.baseUrl,
      deployment: run.deployment,
      ...(run.rejectUndeclared === false ? {} : { rejectUndeclared: true }),
      tokens: {
        creator: tokens.creator,
        creator_user: tokens.creator_user,
        approver: tokens.approver,
        other_org: tokens.other_org,
        other_service: tokens.other_service,
        entitled: tokens.entitled,
        wrong_audience: tokens.wrong_audience,
        forged: tokens.forged,
        expired: tokens.expired,
        dpop_bound: tokens.dpop_bound,
        no_org: tokens.no_org,
        no_scope: tokens.no_scope,
        member: tokens.member,
        admin: tokens.admin,
        approver_surface_token: tokens.approver_surface_token,
        approver_token_without_resolve_scope: tokens.approver_token_without_resolve_scope,
        service_owner: tokens.service_owner,
        owned_service: tokens.owned_service,
        // Rev 22: the mock takes `opener` from a person known only through their caller (rev 23), as from a service
        // principal.
        opener: tokens.external_person,
        external_approver: tokens.external_approver,
        approver_from_surface: tokens.approver_from_surface,
      },
      fixtures: {
        ...MOCK_FIXTURES,
        ...ownedFixtures,
        ...spendingFixtures,
        ...(reversible === undefined ? {} : { reversible_approval_id: reversible }),
      },
      clockControl: `${mock.baseUrl}/__mock/advance`,
      mockControl: `${mock.baseUrl}/__mock/control`,
      ...(run.capabilities === undefined ? {} : { fetch: overlayCapabilities(run.capabilities) }),
    };
    return await runConformance({
      target,
      spec,
      scenarios: run.scenarios ?? loadScenarios(),
      ...(run.only === undefined ? {} : { only: run.only }),
    });
  } finally {
    await mock.stop();
  }
}

/** A fetch that merges `overlay` into the `data` of a capabilities answer and passes everything else through. */
function overlayCapabilities(overlay: Readonly<Record<string, unknown>>): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (response.status !== 200 || new URL(url).pathname !== '/v1/capabilities') return response;
    const body = (await response.json()) as { data: Record<string, unknown> };
    return new Response(JSON.stringify({ ...body, data: { ...body.data, ...overlay } }), {
      status: 200,
      headers: response.headers,
    });
  };
}
