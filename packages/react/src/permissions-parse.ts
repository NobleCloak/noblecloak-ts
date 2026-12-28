/**
 * Response-shape checks for the permissions module. Everything here is pure. A reader returns `undefined` for a body
 * that is not the contract's shape, and a list with one unreadable row is unreadable as a whole: the store reports it
 * as an error and never as an empty list. A kind or a mode the module does not know is kept and flagged, never mapped.
 */
import type {
  AvailabilityEntry,
  ConsideredEntry,
  OtherPolicyView,
  PolicyAuthor,
  PolicyCapabilityFacts,
  PolicyFormsFacts,
  PolicyInfo,
  PolicySubject,
  RoleOption,
  SimulationResult,
  SpendingUsage,
  ToolInfo,
} from './permissions-types.js';
import { toolFactsOf } from './connections-facts.js';
import { parseAmount } from './money.js';
import { toolSpendOf } from './tool-spend.js';
import { KNOWN_POLICY_KINDS, isKnownMode } from './permissions-vocabulary.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** The `data` of an envelope, or the value itself when it has none. */
const unwrap = (value: unknown): unknown =>
  isRecord(value) && 'data' in value ? value.data : value;

function subjectOf(value: unknown): PolicySubject | undefined {
  if (!isRecord(value) || !isText(value.type)) return undefined;
  if (value.id === undefined) return { type: value.type };
  return isText(value.id) ? { type: value.type, id: value.id } : undefined;
}

/** `'all'`, the `tool_ref`s, `undefined` for absent targets, or `null` for targets of another shape. */
function targetsOf(value: unknown): PolicyInfo['targets'] | null {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  if (value.tools === 'all') return 'all';
  // The contract names 1 to 100 tools; an empty list governs nothing and is not a form it sends.
  if (Array.isArray(value.tools) && value.tools.length > 0 && value.tools.every(isText))
    return [...value.tools];
  return null;
}

function authorOf(value: unknown): PolicyAuthor | undefined {
  return isRecord(value) && isText(value.id) && isText(value.kind)
    ? { id: value.id, kind: value.kind }
    : undefined;
}

function stateOf(value: Record<string, unknown>): PolicyInfo['state'] {
  if (value.state === 'draft' || value.state === 'published') return value.state;
  // A state the contract does not document is not read from `published_at`: the policy is placed on no cell.
  if (value.state !== undefined) return 'unknown';
  if (typeof value.published_at === 'string') return 'published';
  if (value.published_at === null) return 'draft';
  return 'unknown';
}

/** One policy as the module holds it; `undefined` when the value is not a `Policy`. */
export function policyOf(value: unknown): PolicyInfo | undefined {
  if (!isRecord(value)) return undefined;
  const { id, version, source, kind, subjects, config } = value;
  if (!isText(id) || !isCount(version) || !isText(source) || !isText(kind)) return undefined;
  if (!Array.isArray(subjects) || !isRecord(config)) return undefined;
  const parsedSubjects = subjects.map(subjectOf);
  if (parsedSubjects.some((s) => s === undefined)) return undefined;
  const targets = targetsOf(value.targets);
  if (targets === null) return undefined;
  const mode =
    kind === 'tool_invocation' && typeof config.mode === 'string' ? config.mode : undefined;
  const updatedBy = authorOf(value.updated_by);
  const extra = (of: unknown, known: readonly string[]): boolean =>
    isRecord(of) && Object.keys(of).some((k) => !known.includes(k));
  const unknownScope =
    isLimitKind(kind) &&
    ((subjects as unknown[]).some((s) => extra(s, ['type', 'id'])) ||
      extra(value.targets, ['tools']));
  // Once each, in the order sent.
  const unenforced = Array.isArray(value.unenforced_targets)
    ? [...new Set(value.unenforced_targets.filter(isText))]
    : [];
  return {
    id,
    version,
    source,
    kind,
    kindKnown: (KNOWN_POLICY_KINDS as readonly string[]).includes(kind),
    // A value that is not text is kept as its JSON: it is some authority the module does not know, so not one it writes.
    ...(value.authority === undefined
      ? {}
      : {
          authority: isText(value.authority) ? value.authority : JSON.stringify(value.authority),
        }),
    ...(typeof value.name === 'string' ? { name: value.name } : {}),
    ...(typeof value.description === 'string' ? { description: value.description } : {}),
    state: stateOf(value),
    subjects: parsedSubjects as PolicySubject[],
    ...(targets === undefined ? {} : { targets }),
    unenforcedTargets: unenforced,
    ...(unknownScope
      ? {
          unknownScope: {
            subjects,
            ...(value.targets === undefined ? {} : { targets: value.targets }),
          },
        }
      : {}),
    config: { ...config },
    ...(mode === undefined ? {} : { mode }),
    modeKnown: isKnownMode(mode),
    ...(value.published_at === null || typeof value.published_at === 'string'
      ? { publishedAt: value.published_at }
      : {}),
    ...(typeof value.updated_at === 'string' ? { updatedAt: value.updated_at } : {}),
    ...(updatedBy === undefined ? {} : { updatedBy }),
    ...(isCount(value.draft_version) ? { draftVersion: value.draft_version } : {}),
    ...(isRecord(value.origin) && isText(value.origin.format) && isText(value.origin.digest)
      ? { origin: { format: value.origin.format, digest: value.origin.digest } }
      : {}),
  };
}

/** Whether a policy is the organisation's (rev 23 `authority`; one that does not say is). Only those are written here. */
export const isOrganisationPolicy = (policy: Pick<PolicyInfo, 'authority'>): boolean =>
  policy.authority === undefined || policy.authority === 'organization';

/** Whether the grid holds this policy and the editor changes it: a `tool_invocation` policy of the organisation. */
export const isEditablePolicy = (policy: PolicyInfo): boolean =>
  policy.kind === 'tool_invocation' && isOrganisationPolicy(policy);

/** The kinds the Limits and availability sections write (contract rev 23), never the grid or the editor. */
export const isLimitKind = (kind: string): kind is 'call_limit' | 'spending' | 'availability' =>
  kind === 'call_limit' || kind === 'spending' || kind === 'availability';

/**
 * Whether the module writes this policy anywhere: one it edits, or one of the organisation's of the kinds the
 * break-glass setting (`approval_routing`) and the Limits and availability sections write.
 */
export const isWrittenPolicy = (policy: PolicyInfo): boolean =>
  isEditablePolicy(policy) ||
  ((policy.kind === 'approval_routing' || isLimitKind(policy.kind)) &&
    isOrganisationPolicy(policy));

/** A `{ data: Policy }` envelope as one policy. */
export function policyEnvelopeOf(value: unknown): PolicyInfo | undefined {
  return policyOf(unwrap(value));
}

export interface Page<T> {
  readonly rows: readonly T[];
  /** The cursor of the next page; absent on the last page. */
  readonly next?: string;
}

/** A list envelope: every row read by `rowOf`, and `meta.next`. One unreadable row makes the page unreadable. */
export function pageOf<T>(
  value: unknown,
  rowOf: (row: unknown) => T | undefined
): Page<T> | undefined {
  if (!isRecord(value) || !Array.isArray(value.data)) return undefined;
  const rows: T[] = [];
  for (const item of value.data as unknown[]) {
    const parsed = rowOf(item);
    if (parsed === undefined) return undefined;
    rows.push(parsed);
  }
  // `meta` is required on a list, and `next` is the cursor or null: anything else could cut the list short unseen.
  if (!isRecord(value.meta)) return undefined;
  const next = value.meta.next;
  if (next === null || next === undefined) return { rows };
  return isText(next) ? { rows, next } : undefined;
}

/** The tool statuses the contract documents (rev 11 `Tool.status`); the enum is open. */
export const KNOWN_TOOL_STATUSES = ['active', 'withdrawn'] as const;

export function toolOf(value: unknown): ToolInfo | undefined {
  if (!isRecord(value) || !isText(value.id) || !isText(value.tool_ref)) return undefined;
  const connection = value.connection_id;
  if (connection !== undefined && connection !== null && typeof connection !== 'string')
    return undefined;
  // Absent is `active` (a server of an earlier revision). Present, it is kept as sent; a value that is not text is kept
  // as its JSON and flagged unknown, so the row and its policies stay on the grid.
  const facts = toolFactsOf(value.facts);
  const sent = value.status;
  const status = sent === undefined ? 'active' : isText(sent) ? sent : JSON.stringify(sent);
  const spend = toolSpendOf(value.spend);
  return {
    ...(spend === undefined
      ? {}
      : spend === 'unreadable'
        ? { spendUnreadable: true as const }
        : { spend }),
    ...(value.spend_missing === true ? { spendMissing: true as const } : {}),
    ...(value.built_in === true ? { builtIn: true as const } : {}),
    status,
    statusKnown: (KNOWN_TOOL_STATUSES as readonly string[]).includes(status),
    id: value.id,
    toolRef: value.tool_ref,
    connectionId: typeof connection === 'string' ? connection : null,
    ...(typeof value.side_effect_level === 'string'
      ? { sideEffectLevel: value.side_effect_level }
      : {}),
    ...(typeof value.description === 'string' ? { description: value.description } : {}),
    // A `facts` member that cannot be read in full is left out (and flagged), so the picker offers no half-read fact.
    ...(facts === undefined
      ? {}
      : facts === 'unreadable'
        ? { factsUnreadable: true as const }
        : { facts }),
  };
}

/** A principal of the directory as a role column: its id, and its display name as the label. */
export function principalRoleOf(value: unknown): RoleOption | undefined {
  if (!isRecord(value) || !isText(value.id)) return undefined;
  return isText(value.display_name)
    ? { id: value.id, label: value.display_name }
    : { id: value.id };
}

/** A connection as its id, its name and, where the service says it, the provider it belongs to (rev 23). */
export function connectionNameOf(
  value: unknown
): { readonly id: string; readonly name: string; readonly providerRef?: string } | undefined {
  return isRecord(value) && isText(value.id) && typeof value.name === 'string'
    ? {
        id: value.id,
        name: value.name,
        ...(isText(value.provider_ref) ? { providerRef: value.provider_ref } : {}),
      }
    : undefined;
}

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** A `SpendingAmount` with no member this module does not know. */
function moneyOf(value: unknown): { amount: number; currency: string } | undefined {
  if (!isRecord(value) || Object.keys(value).some((k) => k !== 'amount' && k !== 'currency'))
    return undefined;
  const { amount, currency } = value;
  return isAmount(amount) && amount > 0 && isText(currency) && /^[A-Z]{3}$/.test(currency)
    ? { amount, currency }
    : undefined;
}

/**
 * `GET /v1/policies/{id}/spending`: what a limit has used in the current period, with the caller page's cursor. A
 * total that is not the contract's shape is unreadable, never zero.
 */
export function spendingUsageOf(value: unknown): SpendingUsage | undefined {
  const body = unwrap(value);
  if (!isRecord(body) || !isRecord(body.period) || !isText(body.period.resets_at)) return undefined;
  const limit = moneyOf(body.limit);
  if (limit === undefined) return undefined;
  const head = { resetsAt: body.period.resets_at, limit };
  if (body.total === 'together')
    return isAmount(body.spent)
      ? { ...head, total: 'together', spent: body.spent, callers: [] }
      : undefined;
  if (body.total !== 'each' || !Array.isArray(body.callers)) return undefined;
  const callers: SpendingUsage['callers'][number][] = [];
  for (const row of body.callers as unknown[]) {
    if (!isRecord(row) || !isAmount(row.spent)) return undefined;
    const caller = subjectOf(row.caller);
    if (caller?.id === undefined) return undefined;
    callers.push({ caller, spent: row.spent });
  }
  const meta = isRecord(value) && isRecord(value.meta) ? value.meta : undefined;
  const next = meta?.next;
  return { ...head, total: 'each', callers, ...(isText(next) ? { next } : {}) };
}

const textsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** `Capabilities.policy_forms`, when it is the contract's shape; a member of another shape is left unread. */
function policyFormsOf(value: unknown): { policyForms?: PolicyFormsFacts } {
  if (!isRecord(value)) return {};
  const form = value.tool_invocation;
  const list = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((x) => typeof x === 'string');
  // Rev 16: the break-glass setting is served when `approval_routing` names its one member.
  const routing = value.approval_routing;
  const approvalRouting =
    isRecord(routing) &&
    list(routing.config_members) &&
    routing.config_members.includes('org_admin_break_glass')
      ? { approvalRouting: true as const }
      : {};
  if (
    !isRecord(form) ||
    !list(form.modes) ||
    !list(form.subject_types) ||
    typeof form.targets_all !== 'boolean' ||
    !list(form.config_members)
  )
    return { policyForms: { ...approvalRouting } };
  return {
    policyForms: {
      ...approvalRouting,
      toolInvocation: {
        modes: [...form.modes],
        subjectTypes: [...form.subject_types],
        targetsAll: form.targets_all,
        configMembers: [...form.config_members],
      },
    },
  };
}

/** The part of `Capabilities` the module reads: what is advertised, never which deployment answered. */
export function policyCapabilitiesOf(value: unknown): PolicyCapabilityFacts | undefined {
  const body = unwrap(value);
  if (!isRecord(body) || !Array.isArray(body.features)) return undefined;
  const features = new Set(textsOf(body.features));
  const entitlements = new Set(textsOf(body.entitlements));
  return {
    served: features.has('policies'),
    author: features.has('policies.author'),
    publish: features.has('policies.publish'),
    importExport: features.has('policies.import_export'),
    principals: features.has('principals'),
    connections: features.has('connections'),
    runs: features.has('runs'),
    suggested: entitlements.has('policies.suggested'),
    approvals: textsOf(body.resolutions).length > 0,
    tightestWins: features.has('policies.tightest_wins'),
    retire: features.has('policies.retire'),
    ...policyFormsOf(body.policy_forms),
    ...(features.has('policies.call_limits')
      ? { callLimits: true as const, ...callCeilingOf(body.limits) }
      : {}),
    ...(features.has('policies.spending_limits') ? { spendingLimits: true as const } : {}),
    ...(features.has('policies.availability') ? { availability: true as const } : {}),
    ...(features.has('tools.built_in') ? { builtInTools: true as const } : {}),
  };
}

/** `Capabilities.limits.call_ceiling`, when it is the contract's shape. */
function callCeilingOf(limits: unknown): Pick<PolicyCapabilityFacts, 'callCeiling'> {
  const ceiling = isRecord(limits) ? limits.call_ceiling : undefined;
  return isRecord(ceiling) &&
    isCount(ceiling.calls) &&
    ceiling.calls > 0 &&
    ceiling.per === 'minute'
    ? { callCeiling: { calls: ceiling.calls, per: 'minute' } }
    : {};
}

/** A `publishedAt` as a time: an instant when it parses, else the earliest, so a value this module cannot read loses. */
const publishedTime = (at: string | null | undefined): number => {
  const time = at == null ? Number.NaN : Date.parse(at);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
};

/**
 * The published `approval_routing` policy in force: the most recently published one (compared as instants, the later
 * in the list on a tie) whose configuration this module can read. `undefined` when there is none.
 */
export function currentRoutingPolicy(
  policies: readonly { readonly policy: PolicyInfo; readonly view: OtherPolicyView }[]
): { readonly policy: PolicyInfo; readonly breakGlass: boolean } | undefined {
  let best: { readonly policy: PolicyInfo; readonly breakGlass: boolean } | undefined;
  for (const { policy, view } of policies) {
    if (policy.kind !== 'approval_routing' || policy.state !== 'published') continue;
    if (view.kind !== 'approval_routing') continue;
    if (
      best === undefined ||
      publishedTime(policy.publishedAt) >= publishedTime(best.policy.publishedAt)
    )
      best = { policy, breakGlass: view.breakGlass };
  }
  return best;
}

/**
 * The organisation's break-glass setting from the policies of other kinds: that of `currentRoutingPolicy`. With none,
 * the setting is the contract's default, on, and `fromPolicy` is false.
 */
export function breakGlassOf(
  policies: readonly { readonly policy: PolicyInfo; readonly view: OtherPolicyView }[]
): {
  readonly on: boolean;
  readonly fromPolicy: boolean;
} {
  const current = currentRoutingPolicy(policies);
  return current === undefined
    ? { on: true, fromPolicy: false }
    : { on: current.breakGlass, fromPolicy: true };
}

/** An `availability` configuration as it is shown, or `undefined` when any part of it is not the contract's shape. */
function availabilityViewOf(
  config: Readonly<Record<string, unknown>>
): Extract<OtherPolicyView, { kind: 'availability' }> | undefined {
  const texts = (value: unknown): value is string[] =>
    Array.isArray(value) && value.length > 0 && value.every(isText);
  const { actions, providers, only, except } = config;
  if (!texts(actions) || (providers !== undefined && !texts(providers))) return undefined;
  // The form ticks only these two, so another could be neither seen nor removed there, nor what goes with it known.
  if (actions.some((action) => action !== 'connect' && action !== 'attach')) return undefined;
  if ((only === undefined) === (except === undefined)) return undefined;
  const listed = only ?? except;
  if (!Array.isArray(listed) || listed.length === 0) return undefined;
  const people: AvailabilityEntry[] = [];
  for (const entry of listed as unknown[]) {
    if (!isRecord(entry) || Object.keys(entry).length !== 1) return undefined;
    if (isText(entry.role)) people.push({ role: entry.role });
    else if (isText(entry.user)) people.push({ user: entry.user });
    else return undefined;
  }
  // A member this version does not read may narrow what the rest says, so nothing of it is summarized.
  if (Object.keys(config).some((k) => !['actions', 'providers', 'only', 'except'].includes(k)))
    return undefined;
  return {
    kind: 'availability',
    actions: [...actions],
    ...(providers === undefined ? {} : { providers: [...providers] }),
    list: only === undefined ? 'except' : 'only',
    people,
  };
}

/**
 * A limit's `except`: empty when absent, `undefined` when it is not a list of subjects with an id and no member this
 * module does not know (an edit would write the entry back without it).
 */
function exceptOf(except: unknown): PolicySubject[] | undefined {
  if (except === undefined) return [];
  if (!Array.isArray(except) || except.length === 0) return undefined;
  const excepted: PolicySubject[] = [];
  for (const entry of except as unknown[]) {
    const subject = subjectOf(entry);
    if (subject?.id === undefined) return undefined;
    if (Object.keys(entry as object).some((k) => k !== 'type' && k !== 'id')) return undefined;
    excepted.push(subject);
  }
  return excepted;
}

/** A `spending` configuration as it is shown, or `undefined` when any part of it is not the contract's shape. */
function spendingViewOf(
  config: Readonly<Record<string, unknown>>
): Extract<OtherPolicyView, { kind: 'spending' }> | undefined {
  const { per, total, over, time_zone: timeZone } = config;
  const limit = moneyOf(config.limit);
  if (limit === undefined) return undefined;
  // An amount the form could not take back as typed (more decimals than its currency has, say) would be saved as
  // another number.
  if (!parseAmount(String(limit.amount), limit.currency).ok) return undefined;
  if (per !== 'day' && per !== 'month') return undefined;
  if (total !== 'each' && total !== 'together') return undefined;
  if (over !== undefined && over !== 'deny' && over !== 'ask') return undefined;
  if (timeZone !== undefined && !isText(timeZone)) return undefined;
  const except = exceptOf(config.except);
  if (except === undefined) return undefined;
  // A member this version does not read may narrow what the rest says, so nothing of it is summarized.
  const known = ['limit', 'per', 'total', 'over', 'time_zone', 'except'];
  if (Object.keys(config).some((k) => !known.includes(k))) return undefined;
  return {
    kind: 'spending',
    amount: limit.amount,
    currency: limit.currency,
    per,
    total,
    over: over ?? 'deny',
    timeZone: timeZone ?? 'UTC',
    except,
  };
}

/** A `call_limit` configuration as it is shown, or `undefined` when any part of it is not the contract's shape. */
function callLimitViewOf(
  config: Readonly<Record<string, unknown>>
): Extract<OtherPolicyView, { kind: 'call_limit' }> | undefined {
  const { calls, per } = config;
  if (!isCount(calls) || calls < 1) return undefined;
  if (per !== 'minute' && per !== 'hour' && per !== 'day') return undefined;
  const excepted = exceptOf(config.except);
  if (excepted === undefined) return undefined;
  // A member this version does not read may narrow what the rest says, so nothing of it is summarized.
  if (Object.keys(config).some((k) => !['calls', 'per', 'except'].includes(k))) return undefined;
  return { kind: 'call_limit', calls, per, except: excepted };
}

/** The only subjects an `availability` policy has (contract rev 23), and the only ones its form writes. */
export const isOrganisationOnly = (subjects: readonly PolicySubject[]): boolean =>
  subjects.length === 1 && subjects[0]?.type === 'organization' && subjects[0].id === undefined;

/** How a policy the grid does not hold is shown: only a well-formed configuration of a known kind is summarized. */
export function otherViewOf(policy: PolicyInfo): OtherPolicyView {
  const config = policy.config;
  // Whose policy it is comes first: one that is not the organisation's says nothing of the organisation's settings.
  if (!isOrganisationPolicy(policy))
    return policy.authority === 'self' ? { kind: 'self_policy' } : { kind: 'opaque' };
  // A subject or a target with a member the module does not know may narrow whom or what the policy covers.
  if (policy.unknownScope !== undefined) return { kind: 'opaque' };
  if (policy.kind === 'availability') {
    const view = isOrganisationOnly(policy.subjects) ? availabilityViewOf(config) : undefined;
    // Tools are what `attach` covers. A policy without it that names some says something a write would drop.
    const stray = Array.isArray(policy.targets) && view?.actions.includes('attach') !== true;
    return view === undefined || stray ? { kind: 'opaque' } : view;
  }
  // A limit whose tools the service did not say cannot be said to be on all of them.
  if (policy.kind === 'call_limit')
    return (
      (policy.targets === undefined ? undefined : callLimitViewOf(config)) ?? { kind: 'opaque' }
    );
  if (policy.kind === 'spending')
    return (
      (policy.targets === undefined ? undefined : spendingViewOf(config)) ?? { kind: 'opaque' }
    );
  if (policy.kind === 'approval_routing')
    return typeof config.org_admin_break_glass === 'boolean'
      ? { kind: 'approval_routing', breakGlass: config.org_admin_break_glass }
      : { kind: 'opaque' };
  if (policy.kind !== 'duplicate_requests' || !isText(config.after_rejection))
    return { kind: 'opaque' };
  return {
    kind: 'duplicate_requests',
    afterRejection: config.after_rejection,
    ...(isCount(config.window_seconds) ? { windowSeconds: config.window_seconds } : {}),
    ...(isCount(config.max_reasks) ? { maxReasks: config.max_reasks } : {}),
  };
}

function consideredEntryOf(
  value: unknown,
  names: ReadonlyMap<string, string>
): ConsideredEntry | undefined {
  if (!isRecord(value) || !isText(value.kind) || !isText(value.result)) return undefined;
  const id = value.id === null ? null : isText(value.id) ? value.id : undefined;
  const version =
    value.version === null ? null : isCount(value.version) ? value.version : undefined;
  if (id === undefined || version === undefined) return undefined;
  const subject = value.subject === undefined ? undefined : subjectOf(value.subject);
  if (value.subject !== undefined && subject === undefined) return undefined;
  if (value.source !== undefined && !isText(value.source)) return undefined;
  if (value.contributed !== undefined && typeof value.contributed !== 'boolean') return undefined;
  // Rev 16: a `rule` or `missing_facts` that is present and not the contract's shape makes the entry unreadable, as
  // `contributed` does: dropping it would show a rule's result as the mode's.
  let rule: ConsideredEntry['rule'];
  if (value.rule !== undefined) {
    if (!isRecord(value.rule) || !isCount(value.rule.index) || !isText(value.rule.then))
      return undefined;
    rule = { index: value.rule.index, then: value.rule.then };
  }
  let missing: string[] | undefined;
  if (value.missing_facts !== undefined) {
    if (!Array.isArray(value.missing_facts) || !value.missing_facts.every(isText)) return undefined;
    missing = [...value.missing_facts];
  }
  const name = id === null ? undefined : names.get(id);
  return {
    kind: value.kind,
    id,
    version,
    result: value.result,
    ...(subject === undefined ? {} : { subject }),
    ...(isText(value.source) ? { source: value.source } : {}),
    ...(isText(value.authority) && value.authority !== 'organization'
      ? { authority: value.authority }
      : {}),
    ...(name === undefined ? {} : { name }),
    ...(typeof value.contributed === 'boolean' ? { contributed: value.contributed } : {}),
    ...(rule === undefined ? {} : { rule }),
    ...(missing === undefined ? {} : { missingFacts: missing }),
  };
}

/**
 * A simulate answer. `names` maps policy ids to the names the list gave them. `appliesToCaller` says whether policy
 * `policyId` was among what the simulation considered for the caller.
 */
export function simulationOf(
  value: unknown,
  policyId: string,
  names: ReadonlyMap<string, string>
): SimulationResult | undefined {
  const body = unwrap(value);
  if (!isRecord(body) || !isText(body.decision) || !isText(body.action_digest)) return undefined;
  if (typeof body.enforced !== 'boolean') return undefined;
  // A member that is present but unreadable makes the answer unreadable: dropping it would turn "this policy decided"
  // into "the default decided", and a missing `would_be` or `rejected_approval_id` into a fact the service never sent.
  for (const member of ['reason', 'would_be', 'rejected_approval_id'] as const)
    if (body[member] !== undefined && !isText(body[member])) return undefined;
  if (
    body.missing_facts !== undefined &&
    !(Array.isArray(body.missing_facts) && body.missing_facts.every(isText))
  )
    return undefined;
  if (
    body.policy !== undefined &&
    !(
      isRecord(body.policy) &&
      isText(body.policy.id) &&
      isCount(body.policy.version) &&
      (body.policy.side_effect_level === undefined || isText(body.policy.side_effect_level))
    )
  )
    return undefined;
  let policy: SimulationResult['policy'];
  if (isRecord(body.policy) && isText(body.policy.id) && isCount(body.policy.version)) {
    policy = {
      id: body.policy.id,
      version: body.policy.version,
      ...(isText(body.policy.side_effect_level)
        ? { sideEffectLevel: body.policy.side_effect_level }
        : {}),
    };
  }
  let considered: SimulationResult['considered'];
  if (body.considered !== undefined) {
    const c = body.considered;
    if (!isRecord(c) || !Array.isArray(c.policies) || !isRecord(c.composed)) return undefined;
    if (!isText(c.composed.decision)) return undefined;
    if (c.composed.reason !== undefined && !isText(c.composed.reason)) return undefined;
    const entries = (c.policies as unknown[]).map((e) => consideredEntryOf(e, names));
    if (entries.some((e) => e === undefined)) return undefined;
    considered = {
      policies: entries as ConsideredEntry[],
      composed: {
        decision: c.composed.decision,
        ...(isText(c.composed.reason) ? { reason: c.composed.reason } : {}),
      },
    };
  }
  const named = policy?.id === policyId;
  const appliesToCaller =
    considered !== undefined
      ? named || considered.policies.some((e) => e.id === policyId)
      : named
        ? true
        : undefined;
  return {
    decision: body.decision,
    ...(isText(body.reason) ? { reason: body.reason } : {}),
    actionDigest: body.action_digest,
    enforced: body.enforced,
    ...(isText(body.would_be) ? { wouldBe: body.would_be } : {}),
    ...(policy === undefined ? {} : { policy }),
    ...(isText(body.rejected_approval_id) ? { rejectedApprovalId: body.rejected_approval_id } : {}),
    ...(Array.isArray(body.missing_facts) ? { missingFacts: [...body.missing_facts] } : {}),
    ...(considered === undefined ? {} : { considered }),
    ...(appliesToCaller === undefined ? {} : { appliesToCaller }),
  };
}
