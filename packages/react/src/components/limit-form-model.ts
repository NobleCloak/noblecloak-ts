/**
 * The state of the limit form and what it writes: from a policy to the fields, from the fields to a policy write and
 * the view its sentence is made of, and which published limits cover the same callers and tools. Pure: no React.
 */
import { parseAmount } from '../money.js';
import { isLimitKind, isOrganisationPolicy } from '../permissions-parse.js';
import type {
  OtherPoliciesState,
  OtherPolicyView,
  PolicyInfo,
  PolicySubject,
  PolicyWorkingCopy,
} from '../permissions-types.js';
import type { PermissionsLabelKey } from './permissions-labels.js';

export type LimitKind = 'call_limit' | 'spending';

/** A subject being chosen and not yet added: its type and what was typed or picked for its id. */
export interface SubjectPick {
  readonly type: string;
  readonly id: string;
}

export const NO_PICK: SubjectPick = { type: 'organization', id: '' };

export interface LimitFields {
  readonly kind: LimitKind;
  readonly subjects: readonly PolicySubject[];
  readonly pick: SubjectPick;
  /** Spending only; nothing is chosen in advance. */
  readonly total: '' | 'each' | 'together';
  readonly toolsMode: 'all' | 'named';
  readonly tools: readonly string[];
  readonly calls: string;
  readonly callPer: 'minute' | 'hour' | 'day';
  readonly amount: string;
  readonly currency: string;
  readonly spendPer: 'day' | 'month';
  readonly timeZone: string;
  readonly over: 'deny' | 'ask';
  readonly except: readonly PolicySubject[];
  readonly exceptPick: SubjectPick;
  readonly name: string;
}

/** The browser's time zone, `UTC` where it does not say. */
export function browserTimeZone(): string {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone as string | undefined;
  return zone === undefined || zone === '' ? 'UTC' : zone;
}

/** Whether the runtime knows `zone` as an IANA name; an offset such as `+05:00` is no name. */
export function isTimeZoneName(zone: string): boolean {
  if (zone === '' || /^[+-]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function newFields(kind: LimitKind, over: Partial<LimitFields> = {}): LimitFields {
  return {
    kind,
    subjects: [],
    pick: NO_PICK,
    total: '',
    toolsMode: 'all',
    tools: [],
    calls: '',
    callPer: 'minute',
    amount: '',
    currency: '',
    spendPer: 'day',
    timeZone: browserTimeZone(),
    over: 'deny',
    except: [],
    // The organisation cannot be excepted, so that picker starts at a role.
    exceptPick: { type: 'role', id: '' },
    name: '',
    ...over,
  };
}

/** The fields that show `policy`, whose configuration `view` reads in full. */
export function fieldsOf(
  policy: PolicyInfo,
  view: Extract<OtherPolicyView, { kind: 'call_limit' | 'spending' }>
): LimitFields {
  const targets = policy.targets ?? 'all';
  const common: Partial<LimitFields> = {
    subjects: policy.subjects,
    toolsMode: targets === 'all' ? 'all' : 'named',
    tools: targets === 'all' ? [] : targets,
    except: view.except,
    name: policy.name ?? '',
  };
  return view.kind === 'call_limit'
    ? newFields('call_limit', { ...common, calls: String(view.calls), callPer: view.per })
    : newFields('spending', {
        ...common,
        total: view.total,
        // A view's amount is one the form reads back as written: see `spendingViewOf`.
        amount: String(view.amount),
        currency: view.currency,
        spendPer: view.per,
        timeZone: view.timeZone,
        over: view.over,
      });
}

export type FieldName =
  | 'subjects'
  | 'pick'
  | 'total'
  | 'tools'
  | 'calls'
  | 'amount'
  | 'currency'
  | 'timeZone'
  | 'exceptPick';

export type LimitProblems = Partial<Record<FieldName, PermissionsLabelKey>>;

/** What the fields say: the write and the view of its configuration, once every member of it can be read. */
export interface LimitBuild {
  readonly problems: LimitProblems;
  readonly built?: {
    readonly write: PolicyWorkingCopy;
    readonly view: Extract<OtherPolicyView, { kind: 'call_limit' | 'spending' }>;
  };
}

const AMOUNT_PROBLEMS = {
  format: 'limitProblemAmountFormat',
  decimals: 'limitProblemAmountDecimals',
  zero: 'limitProblemAmountZero',
  large: 'limitProblemAmountLarge',
} as const;

/** Whether a caller was chosen in the picker and not added: saving would leave it out without saying so. */
const unadded = (pick: SubjectPick): boolean => pick.type !== 'organization' && pick.id !== '';

export function buildLimit(fields: LimitFields): LimitBuild {
  const problems: LimitProblems = {};
  const spending = fields.kind === 'spending';
  if (fields.subjects.length === 0) problems.subjects = 'limitProblemSubjects';
  if (unadded(fields.pick)) problems.pick = 'limitProblemPick';
  if (unadded(fields.exceptPick)) problems.exceptPick = 'limitProblemPick';
  if (fields.toolsMode === 'named' && fields.tools.length === 0)
    problems.tools = 'limitProblemTools';
  if (spending && fields.total === '') problems.total = 'limitProblemTotal';

  let calls = 0;
  let amount = 0;
  if (!spending) {
    calls = /^[1-9][0-9]*$/.test(fields.calls) ? Number(fields.calls) : 0;
    if (calls < 1 || calls > 1_000_000) problems.calls = 'limitProblemCalls';
  } else {
    if (!/^[A-Z]{3}$/.test(fields.currency)) problems.currency = 'limitProblemCurrency';
    const parsed = parseAmount(fields.amount, fields.currency);
    if (parsed.ok) amount = parsed.amount;
    else problems.amount = AMOUNT_PROBLEMS[parsed.problem];
    if (!isTimeZoneName(fields.timeZone)) problems.timeZone = 'limitProblemTimeZone';
  }
  // A choice not yet added leaves what is built whole: it only stops the save.
  if (Object.keys(problems).some((key) => key !== 'pick' && key !== 'exceptPick'))
    return { problems };

  const except = fields.except.map((s) => ({ ...s }));
  const excepted = except.length === 0 ? {} : { except };
  const view: NonNullable<LimitBuild['built']>['view'] = spending
    ? {
        kind: 'spending',
        amount,
        currency: fields.currency,
        per: fields.spendPer,
        total: fields.total === 'each' ? 'each' : 'together',
        over: fields.over,
        timeZone: fields.timeZone,
        except,
      }
    : { kind: 'call_limit', calls, per: fields.callPer, except };
  const config =
    view.kind === 'spending'
      ? {
          limit: { amount: view.amount, currency: view.currency },
          per: view.per,
          total: view.total,
          over: view.over,
          time_zone: view.timeZone,
          ...excepted,
        }
      : { calls: view.calls, per: view.per, ...excepted };
  return {
    problems,
    built: {
      view,
      write: {
        kind: fields.kind,
        ...(fields.name === '' ? {} : { name: fields.name }),
        subjects: fields.subjects,
        targets: fields.toolsMode === 'all' ? 'all' : fields.tools,
        config,
      },
    },
  };
}

const isEveryone = (s: PolicySubject): boolean =>
  s.type === 'organization' || (s.type === 'role' && s.id === 'everyone');

/**
 * Whether two lists of subjects name some caller in common, as far as the policies say: the organisation and the role
 * `everyone` hold everyone, and otherwise only the same entry. Who holds a role is not known here.
 */
const subjectsMeet = (a: readonly PolicySubject[], b: readonly PolicySubject[]): boolean =>
  a.some(isEveryone) ||
  b.some(isEveryone) ||
  a.some((x) => b.some((y) => x.type === y.type && x.id === y.id));

const targetsMeet = (a: PolicyInfo['targets'], b: PolicyInfo['targets']): boolean =>
  a === undefined ||
  b === undefined ||
  a === 'all' ||
  b === 'all' ||
  a.some((ref) => b.includes(ref));

/**
 * The published call limits that replace the built-in ceiling for everyone they do not except: by the minute, on all
 * tools, for the organisation or the role `everyone`. One on a role or a caller replaces it for those alone, and is
 * not listed.
 */
export function ceilingReplacedBy(others: OtherPoliciesState): readonly PolicyInfo[] {
  return others.policies
    .filter(
      ({ policy, view }) =>
        view.kind === 'call_limit' &&
        view.per === 'minute' &&
        !view.except.some(isEveryone) &&
        policy.state === 'published' &&
        policy.targets === 'all' &&
        policy.subjects.some(isEveryone)
    )
    .map((entry) => entry.policy);
}

/**
 * The published limits of the same kind that cover some of the same callers and tools as `write`. A spending limit in
 * another currency does not apply to a call with it, and is left out; one whose configuration cannot be read is kept.
 */
export function coveringLimits(
  write: Pick<PolicyWorkingCopy, 'kind' | 'subjects' | 'targets' | 'config'>,
  others: OtherPoliciesState,
  selfId?: string
): readonly PolicyInfo[] {
  if (!isLimitKind(write.kind)) return [];
  const currency = (write.config.limit as { currency?: unknown } | undefined)?.currency;
  return others.policies
    .filter(
      ({ policy, view }) =>
        policy.id !== selfId &&
        policy.kind === write.kind &&
        policy.state === 'published' &&
        isOrganisationPolicy(policy) &&
        (view.kind !== 'spending' || view.currency === currency) &&
        subjectsMeet(write.subjects, policy.subjects) &&
        targetsMeet(write.targets, policy.targets)
    )
    .map((entry) => entry.policy);
}
