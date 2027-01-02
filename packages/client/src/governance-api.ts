/**
 * The module API's `/v1` operations: one method per operation, each returning the unwrapped `data` or a
 * {@link Problem}. A network failure, a 5xx or an unreadable body throws `ModuleApiError('unreachable')`;
 * the callers decide what a 4xx means.
 */
import { createClient } from './client.js';
import type { ClientOptions, ModuleApiClient } from './client.js';
import { FeatureNotServedError } from './feature-not-served.js';
import { ModuleApiError, messageOf } from './module-api-error.js';
import type { Jwks } from './resumption.js';
import type { components } from './schema.js';
import type { Answer, Problem } from './transient.js';

type Schemas = components['schemas'];

export type Capabilities = Schemas['Capabilities'];
export type DecisionRequest = Schemas['DecisionRequest'];
export type Decision = Schemas['Decision'];
export type Approval = Schemas['Approval'];
export type Resumption = Schemas['Resumption'];
export type RecordCreate = Schemas['RecordCreate'];
export type ContinuationBody = Schemas['Continuation'];
export type CreateApprovalRequest = Schemas['CreateApprovalRequest'];
export type ApprovalHandle = Schemas['ApprovalHandle'];
export type PolicySetProposal = Schemas['PolicySetProposal'];
export type Agent = Schemas['Agent'];
/** What an opener that keeps the arguments says about a call (rev 22, `approvals.opener_view`). */
export type OpenerStatement = Schemas['OpenerStatement'];
export type Policy = Schemas['Policy'];
export type PolicyWrite = Schemas['PolicyWrite'];
export type Tool = Schemas['Tool'];
export type ToolWrite = Schemas['ToolWrite'];
export type ToolPatch = Schemas['ToolPatch'];
/**
 * What a `spending` policy has used (rev 23), with the cursor of the next page of `callers` or null. `total` says which
 * it carries: `spent` for a `together` limit, `callers` for an `each` one.
 */
export type PolicySpending = Pick<Schemas['PolicySpending'], 'period' | 'limit'> & {
  readonly next: string | null;
} & (
    | { readonly total: 'together'; readonly spent: number; readonly callers?: never }
    | {
        readonly total: 'each';
        readonly callers: NonNullable<Schemas['PolicySpending']['callers']>;
        readonly spent?: never;
      }
  );

/** Whether a spending read carries what its `total` says it does. */
const carriesItsTotal = (data: Record<string, unknown>): boolean =>
  data.total === 'together'
    ? typeof data.spent === 'number'
    : data.total === 'each' && Array.isArray(data.callers);
/** One page of a list: its rows, and the cursor of the next page or null. */
export interface Page<T> {
  readonly rows: T[];
  readonly next: string | null;
}

export interface ApiOptions {
  readonly baseUrl: string;
  readonly getToken: () => string | Promise<string>;
  readonly fetch?: typeof globalThis.fetch;
  /** DPoP proof hook (RFC 9449), forwarded to `createClient`; ignored when `client` is given. */
  readonly dpopProof?: ClientOptions['dpopProof'];
  /** A client to use instead of building one from `baseUrl`, `getToken` and `fetch`. */
  readonly client?: ModuleApiClient;
  /**
   * Errors for which this returns true are re-thrown unwrapped, never turned into `unreachable`: what the
   * caller's `getToken` (or anything else the request calls) throws and the caller needs to see as itself.
   * Default: none.
   */
  readonly isPassThrough?: (error: unknown) => boolean;
}

interface Raw {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly response: Response;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function problemOf(status: number, error: unknown): Problem {
  const type = isObject(error) && typeof error.type === 'string' ? error.type : '';
  const detail = isObject(error) && typeof error.detail === 'string' ? error.detail : undefined;
  const reason = isObject(error) && typeof error.reason === 'string' ? error.reason : undefined;
  const refusalCode = isObject(error) && typeof error.code === 'string' ? error.code : undefined;
  const rejectedApprovalId =
    isObject(error) && typeof error.rejected_approval_id === 'string'
      ? error.rejected_approval_id
      : undefined;
  const code = type.slice(type.lastIndexOf('/') + 1);
  const approvalId =
    code === 'continuation_conflict' && isObject(error) && typeof error.approval_id === 'string'
      ? error.approval_id
      : undefined;
  return {
    status,
    code,
    ...(detail === undefined ? {} : { detail }),
    ...(reason === undefined ? {} : { reason }),
    ...(refusalCode === undefined ? {} : { refusalCode }),
    ...(rejectedApprovalId === undefined ? {} : { rejectedApprovalId }),
    ...(approvalId === undefined ? {} : { approvalId }),
  };
}

/**
 * A list envelope as a page. One that is not a list, or whose cursor is neither a string nor null, is an unreadable
 * answer, not an empty one: reading it as "no approvals" would leave answered approvals alone.
 */
function pageOf<T>(data: unknown, envelope: Record<string, unknown>, what: string): Page<T> {
  if (!Array.isArray(data))
    throw new ModuleApiError('unreachable', `/v1 answered ${what} page whose data is not an array`);
  const meta = isObject(envelope.meta) ? envelope.meta : {};
  const next: unknown = meta.next ?? null;
  if (next !== null && typeof next !== 'string')
    throw new ModuleApiError(
      'unreachable',
      `/v1 answered ${what} page whose meta.next is not a string or null`
    );
  return { rows: data as T[], next };
}

/** The capability feature a deployment lists when it takes caller tags and the `tag` filter (rev 21). */
const TAGS_FEATURE = 'approvals.tags';

/** The capability feature a deployment lists when it takes an `opener` statement (rev 22). */
const OPENER_VIEW_FEATURE = 'approvals.opener_view';

/** The capability feature a deployment lists when an approval can say which call it undoes (rev 24). */
const UNDO_OF_FEATURE = 'approvals.undo_of';

/** The capability feature a deployment lists when a person may write policies for their own calls (rev 23). */
const SELF_TIGHTENING_FEATURE = 'policies.self_tightening';

/** The capability feature a deployment lists when it takes policies of kind `availability` (rev 23). */
const AVAILABILITY_FEATURE = 'policies.availability';

/** The capability feature a deployment lists when it takes policies of kind `call_limit` (rev 23). */
const CALL_LIMITS_FEATURE = 'policies.call_limits';

/** The capability feature a deployment lists when it takes spending limits and a tool's `spend` (rev 23). */
const SPENDING_LIMITS_FEATURE = 'policies.spending_limits';

/** The policy kinds only a deployment that lists a feature takes, with that feature. */
const FEATURE_OF_KIND: ReadonlyMap<string, string> = new Map([
  ['availability', AVAILABILITY_FEATURE],
  ['call_limit', CALL_LIMITS_FEATURE],
  ['spending', SPENDING_LIMITS_FEATURE],
]);

/** Everything a governed runtime asks of `/v1`. */
export class GovernanceApi {
  readonly #client: ModuleApiClient;
  readonly #isPassThrough: (error: unknown) => boolean;
  readonly baseUrl: string;
  /** The capabilities read made for a feature check; kept once it succeeds, dropped when it does not. */
  #capabilities: Promise<Answer<Capabilities>> | undefined;

  constructor(options: ApiOptions) {
    this.baseUrl = options.baseUrl;
    this.#isPassThrough = options.isPassThrough ?? (() => false);
    this.#client =
      options.client ??
      createClient({
        baseUrl: options.baseUrl,
        getToken: options.getToken,
        ...(options.dpopProof === undefined ? {} : { dpopProof: options.dpopProof }),
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      });
  }

  async #call<T>(
    operation: () => Promise<Raw>,
    unwrap: (data: unknown, envelope: Record<string, unknown>) => T
  ): Promise<Answer<T>> {
    let raw: Raw;
    try {
      raw = await operation();
    } catch (error) {
      if (this.#isPassThrough(error)) throw error;
      throw new ModuleApiError('unreachable', `/v1 could not be reached: ${messageOf(error)}`, {
        cause: error,
      });
    }
    const status = raw.response.status;
    if (status >= 500) throw new ModuleApiError('unreachable', `/v1 answered ${String(status)}`);
    if (!raw.response.ok) return { ok: false, problem: problemOf(status, raw.error) };
    const envelope = raw.data;
    if (!isObject(envelope) || !('data' in envelope)) {
      throw new ModuleApiError(
        'unreachable',
        `/v1 answered ${String(status)} without a data member`
      );
    }
    return { ok: true, data: unwrap(envelope.data, envelope) };
  }

  capabilities(): Promise<Answer<Capabilities>> {
    return this.#call(
      () => this.#client.GET('/v1/capabilities'),
      (data) => data as Capabilities
    );
  }

  /**
   * Runs `send` when the deployment lists `feature`, after one cached capabilities read. Throws
   * {@link FeatureNotServedError} without sending when it does not. A capabilities read that is a problem
   * (4xx) is returned as the call's answer and not cached; one that fails (network, 5xx) throws as
   * `capabilities()` does and is not cached either.
   */
  async #requiring<T>(feature: string, send: () => Promise<Answer<T>>): Promise<Answer<T>> {
    const read = (this.#capabilities ??= this.capabilities());
    let answer: Answer<Capabilities>;
    try {
      answer = await read;
    } catch (error) {
      if (this.#capabilities === read) this.#capabilities = undefined;
      throw error;
    }
    if (!answer.ok) {
      if (this.#capabilities === read) this.#capabilities = undefined;
      return answer;
    }
    if (!answer.data.features.includes(feature)) throw new FeatureNotServedError(feature);
    return send();
  }

  async jwks(): Promise<Jwks> {
    let response: Response;
    try {
      const raw = await this.#client.GET('/.well-known/jwks.json', { parseAs: 'json' });
      response = raw.response;
      if (response.ok && isObject(raw.data) && Array.isArray(raw.data.keys)) return raw.data;
    } catch (error) {
      if (this.#isPassThrough(error)) throw error;
      throw new ModuleApiError(
        'unreachable',
        `the key set could not be read: ${messageOf(error)}`,
        {
          cause: error,
        }
      );
    }
    throw new ModuleApiError('unreachable', `the key set answered ${String(response.status)}`);
  }

  createRun(idempotencyKey: string): Promise<Answer<Schemas['Run']>> {
    return this.#call(
      () =>
        this.#client.POST('/v1/runs', {
          body: { kind: 'external' },
          params: { header: { 'Idempotency-Key': idempotencyKey } },
        }),
      (data) => data as Schemas['Run']
    );
  }

  /**
   * Runs `send` when the deployment lists every feature the body's optional members need: `approvals.tags` for a
   * non-empty `tags` and (rev 22) `approvals.opener_view` for `opener`.
   */
  #guarded<T>(
    body: { tags?: readonly string[] | undefined; opener?: OpenerStatement | undefined },
    send: () => Promise<Answer<T>>
  ): Promise<Answer<T>> {
    const tagged = this.#hasTags(body.tags) ? () => this.#requiring(TAGS_FEATURE, send) : send;
    return body.opener === undefined ? tagged() : this.#requiring(OPENER_VIEW_FEATURE, tagged);
  }

  /**
   * Decides one call (`POST /v1/decisions`). A non-empty `tags` needs `approvals.tags` and an `opener` needs
   * `approvals.opener_view`: a deployment that does not list it makes this throw {@link FeatureNotServedError}
   * before anything but the (cached) capabilities read is sent. An empty `tags` counts as none and is not sent (a
   * rev 20 deployment closes the body and would answer 400). When the capabilities read for that check is itself
   * a problem (a 4xx), that problem is returned as this call's own answer: the decision is not sent.
   */
  decide(body: DecisionRequest): Promise<Answer<Decision>> {
    const sent = this.#withoutEmptyTags(body);
    const send = (): Promise<Answer<Decision>> =>
      this.#call(
        () => this.#client.POST('/v1/decisions', { body: sent }),
        (data) => data as Decision
      );
    return this.#guarded(body, send);
  }

  #hasTags(tags: readonly string[] | undefined): boolean {
    return tags !== undefined && tags.length > 0;
  }

  /** The body without an empty `tags` member: an empty list is no tags, and an older deployment refuses the member. */
  #withoutEmptyTags<T extends { tags?: readonly string[] | undefined }>(body: T): T {
    if (body.tags === undefined || body.tags.length > 0) return body;
    const rest: Record<string, unknown> = { ...body };
    delete rest.tags;
    return rest as T;
  }

  /**
   * Opens an approval for an action (`POST /v1/approvals`): the data is the handle, `created` telling a new
   * obligation from an open one the same call already had. The idempotency key is optional. A non-empty `tags`
   * needs `approvals.tags` and an `opener` needs `approvals.opener_view`, as for {@link GovernanceApi.decide}, and
   * (rev 24) `undo_of` needs `approvals.undo_of`; an empty `tags` is not sent, and a capabilities read for that check that is a problem is returned as this call's
   * own answer.
   */
  createApproval(
    body: CreateApprovalRequest,
    idempotencyKey?: string
  ): Promise<Answer<ApprovalHandle>> {
    // Rev 24: `undo_of` needs `approvals.undo_of`, checked here since no other call takes it.
    const sent = this.#withoutEmptyTags(body);
    const send = (): Promise<Answer<ApprovalHandle>> =>
      this.#call(
        () =>
          this.#client.POST('/v1/approvals', {
            body: sent,
            ...(idempotencyKey === undefined
              ? {}
              : { params: { header: { 'Idempotency-Key': idempotencyKey } } }),
          }),
        (data) => data as ApprovalHandle
      );
    return this.#guarded(
      body,
      body.undo_of === undefined ? send : () => this.#requiring(UNDO_OF_FEATURE, send)
    );
  }

  /** Declares an agent of the organisation (`POST /v1/agents`). The idempotency key is optional. */
  createAgent(name: string, idempotencyKey?: string): Promise<Answer<Agent>> {
    return this.#call(
      () =>
        this.#client.POST('/v1/agents', {
          body: { name },
          ...(idempotencyKey === undefined
            ? {}
            : { params: { header: { 'Idempotency-Key': idempotencyKey } } }),
        }),
      (data) => data as Agent
    );
  }

  /**
   * Reads one declared agent of the organisation (`GET /v1/agents/{id}`). `principal_id` is the service
   * principal the agent is bound to, null when unbound; a deployment before contract rev 13 omits it.
   * An agent that is absent, another organisation's, or whose id is not a UUID is 404.
   */
  getAgent(id: string): Promise<Answer<Agent>> {
    return this.#call(
      () => this.#client.GET('/v1/agents/{id}', { params: { path: { id } } }),
      (data) => data as Agent
    );
  }

  getApproval(id: string): Promise<Answer<Approval>> {
    return this.#call(
      () => this.#client.GET('/v1/approvals/{id}', { params: { path: { id } } }),
      (data) => data as Approval
    );
  }

  waitApproval(
    id: string,
    timeoutSeconds: number,
    signal?: AbortSignal
  ): Promise<Answer<Approval>> {
    return this.#call(
      () =>
        this.#client.GET('/v1/approvals/{id}/wait', {
          params: { path: { id }, query: { timeout: timeoutSeconds } },
          ...(signal === undefined ? {} : { signal }),
        }),
      (data) => data as Approval
    );
  }

  getResumption(id: string): Promise<Answer<Resumption>> {
    return this.#call(
      () => this.#client.GET('/v1/approvals/{id}/resumption', { params: { path: { id } } }),
      (data) => data as Resumption
    );
  }

  consume(
    id: string,
    resumeToken: string,
    toolRef: string,
    args: Record<string, unknown>
  ): Promise<Answer<Schemas['ConsumeResult']>> {
    return this.#call(
      () =>
        this.#client.POST('/v1/approvals/{id}/consume', {
          params: { path: { id } },
          body: { resume_token: resumeToken, action: { tool_ref: toolRef, arguments: args } },
        }),
      (data) => data as Schemas['ConsumeResult']
    );
  }

  withdraw(id: string): Promise<Answer<Approval>> {
    return this.#call(
      () => this.#client.POST('/v1/approvals/{id}/withdraw', { params: { path: { id } } }),
      (data) => data as Approval
    );
  }

  appendRecord(body: RecordCreate, idempotencyKey: string): Promise<Answer<Schemas['Record']>> {
    return this.#call(
      () =>
        this.#client.POST('/v1/records', {
          body,
          params: { header: { 'Idempotency-Key': idempotencyKey } },
        }),
      (data) => data as Schemas['Record']
    );
  }

  /**
   * One page of the approvals in `state` that this principal created, newest first (`created_by=me`: a
   * worker may run under a user token, which sees its organisation's approvals, so it always asks).
   * `options.tags` keeps the approvals carrying any of them (`tag=a,b`) and needs `approvals.tags`: a
   * deployment that does not list it makes this throw {@link FeatureNotServedError} without listing. An empty
   * `tags` is no filter (no `tag` parameter) and reads nothing; when the capabilities read for the check is itself
   * a problem (a 4xx), that problem is returned as this call's own answer and nothing is listed.
   */
  listApprovals(
    state: Schemas['ApprovalState'],
    cursor?: string,
    options?: { readonly tags?: readonly string[] }
  ): Promise<Answer<Page<Approval>>> {
    const tags = options?.tags;
    const send = (): Promise<Answer<Page<Approval>>> => this.#listPage(state, cursor, tags);
    return this.#hasTags(tags)
      ? this.#requiring(TAGS_FEATURE, send)
      : this.#listPage(state, cursor);
  }

  #listPage(
    state: Schemas['ApprovalState'],
    cursor: string | undefined,
    tags?: readonly string[]
  ): Promise<Answer<Page<Approval>>> {
    return this.#call(
      () =>
        this.#client.GET('/v1/approvals', {
          params: {
            query: {
              state,
              created_by: 'me',
              ...(cursor === undefined ? {} : { cursor }),
              ...(this.#hasTags(tags) ? { tag: (tags ?? []).join(',') } : {}),
            },
          },
        }),
      (data, envelope) => pageOf<Approval>(data, envelope, 'an approvals')
    );
  }

  /**
   * One page of the policies the caller may read (`GET /v1/policies`). `authority: 'self'` asks for the policies people
   * wrote for their own calls (rev 23), which the list leaves out otherwise, and needs `policies.self_tightening`: a
   * deployment that does not list it makes this throw {@link FeatureNotServedError} without listing, since one that
   * predates rev 23 would ignore the parameter and answer the organisation's policies.
   */
  listPolicies(
    options: { readonly authority?: 'self'; readonly cursor?: string } = {}
  ): Promise<Answer<Page<Policy>>> {
    const { authority, cursor } = options;
    const send = (): Promise<Answer<Page<Policy>>> =>
      this.#call(
        () =>
          this.#client.GET('/v1/policies', {
            params: {
              query: {
                ...(authority === undefined ? {} : { authority }),
                ...(cursor === undefined ? {} : { cursor }),
              },
            },
          }),
        (data, envelope) => pageOf<Policy>(data, envelope, 'a policies')
      );
    return authority === undefined ? send() : this.#requiring(SELF_TIGHTENING_FEATURE, send);
  }

  /**
   * Writes a draft policy (`POST /v1/policies`). Since rev 23 a policy of kind `availability` needs
   * `policies.availability`, one of kind `call_limit` needs `policies.call_limits` and one of kind `spending` needs
   * `policies.spending_limits`: a deployment that does not list the feature makes this throw
   * {@link FeatureNotServedError} without sending. Whether a policy is one its author wrote for themselves is the
   * deployment's to say (`Policy.authority`), so nothing is refused here for that: a deployment that takes none
   * answers 403.
   */
  createPolicy(body: PolicyWrite): Promise<Answer<Policy>> {
    const send = (): Promise<Answer<Policy>> =>
      this.#call(
        () => this.#client.POST('/v1/policies', { body }),
        (data) => data as Policy
      );
    const feature = FEATURE_OF_KIND.get(body.kind);
    return feature === undefined ? send() : this.#requiring(feature, send);
  }

  /**
   * Registers a tool (`POST /v1/tools`). A body with `spend` (rev 23) needs `policies.spending_limits`: a deployment
   * that does not list it makes this throw {@link FeatureNotServedError} without sending.
   */
  registerTool(body: ToolWrite): Promise<Answer<Tool>> {
    const send = (): Promise<Answer<Tool>> =>
      this.#call(
        () => this.#client.POST('/v1/tools', { body }),
        (data) => data as Tool
      );
    return body.spend === undefined ? send() : this.#requiring(SPENDING_LIMITS_FEATURE, send);
  }

  /**
   * Changes a tool (`PATCH /v1/tools/{id}`). A body with `spend` (rev 23), `null` included, needs
   * `policies.spending_limits`, as for {@link registerTool}. Only an administrator may send it; the deployment answers
   * anyone else 403.
   */
  updateTool(id: string, body: ToolPatch): Promise<Answer<Tool>> {
    const send = (): Promise<Answer<Tool>> =>
      this.#call(
        () => this.#client.PATCH('/v1/tools/{id}', { params: { path: { id } }, body }),
        (data) => data as Tool
      );
    return body.spend === undefined ? send() : this.#requiring(SPENDING_LIMITS_FEATURE, send);
  }

  /**
   * What a `spending` policy has used in its current period (`GET /v1/policies/{id}/spending`, rev 23), for an
   * administrator: `spent` for a `together` limit, or a page of `callers` for an `each` one, continued with `cursor`
   * while `next` is not null. Needs `policies.spending_limits`, as writing the limit does.
   */
  getPolicySpending(
    id: string,
    options: { readonly cursor?: string } = {}
  ): Promise<Answer<PolicySpending>> {
    const { cursor } = options;
    const send = (): Promise<Answer<PolicySpending>> =>
      this.#call(
        () =>
          this.#client.GET('/v1/policies/{id}/spending', {
            params: { path: { id }, query: cursor === undefined ? {} : { cursor } },
          }),
        (data, envelope) => {
          if (!isObject(data))
            throw new ModuleApiError(
              'unreachable',
              '/v1 answered a spending read whose data is not an object'
            );
          const next: unknown = isObject(envelope.meta) ? (envelope.meta.next ?? null) : null;
          if (next !== null && typeof next !== 'string')
            throw new ModuleApiError(
              'unreachable',
              '/v1 answered a spending page whose meta.next is not a string or null'
            );
          if (!carriesItsTotal(data))
            throw new ModuleApiError(
              'unreachable',
              '/v1 answered a spending read without the total it says it has'
            );
          return { ...data, next } as unknown as PolicySpending;
        }
      );
    return this.#requiring(SPENDING_LIMITS_FEATURE, send);
  }

  /** The `approval.updated` events of the approvals this principal created (`created_by=me`); resolves to the response body. */
  async stream(signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    let raw: { data?: unknown; response: Response };
    try {
      raw = await this.#client.GET('/v1/approvals/stream', {
        params: { query: { created_by: 'me' } },
        parseAs: 'stream',
        signal,
      });
    } catch (error) {
      if (this.#isPassThrough(error)) throw error;
      throw new ModuleApiError(
        'unreachable',
        `the approval stream could not be opened: ${messageOf(error)}`,
        {
          cause: error,
        }
      );
    }
    if (!raw.response.ok || !(raw.data instanceof ReadableStream)) {
      throw new ModuleApiError(
        'unreachable',
        `the approval stream answered ${String(raw.response.status)}`
      );
    }
    return raw.data as ReadableStream<Uint8Array>;
  }
}

export type { Answer, Problem } from './transient.js';
export { ModuleApiError, type ModuleApiErrorCode } from './module-api-error.js';
export { isTransient, isTransientStatus } from './transient.js';
export type { Jwks } from './resumption.js';
