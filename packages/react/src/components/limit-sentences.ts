/**
 * The policies of kind `call_limit`, `spending` and `availability` (contract rev 23) in words: one function for each,
 * used by their lists, their forms and the warning before a publish. Every string a service sent is escaped.
 */
import { formatMoney } from '../money.js';
import type { OtherPolicyView, PolicyInfo, PolicySubject } from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import type { PermissionsTranslate } from './permissions-labels.js';

/** Whom a policy names and which tools: the members a sentence takes from the policy, beside its configuration. */
export type Covered = Pick<PolicyInfo, 'subjects' | 'targets'>;

type SubjectText = (subject: PolicySubject) => string;

const list = (values: readonly string[]): string =>
  values.map((value) => escapeInvisible(value)).join(', ');

/** Subjects as a sentence names them; the organisation and the role `everyone` both read as everyone. */
export function peopleText(
  subjects: readonly PolicySubject[],
  t: PermissionsTranslate,
  subjectText: SubjectText
): string {
  return [
    ...new Set(
      subjects.map((subject) =>
        subject.type === 'organization' || (subject.type === 'role' && subject.id === 'everyone')
          ? t('callLimitEveryone')
          : subjectText(subject)
      )
    ),
  ].join(', ');
}

const CALL_PERIOD_LABELS = {
  minute: 'callLimitPerMinute',
  hour: 'callLimitPerHour',
  day: 'callLimitPerDay',
} as const;

/** Who a call limit covers, how often each may call, which tools, and who it leaves out. */
export function callLimitText(
  view: Extract<OtherPolicyView, { kind: 'call_limit' }>,
  policy: Covered,
  t: PermissionsTranslate,
  subjectText: SubjectText
): string {
  const period = t(CALL_PERIOD_LABELS[view.per]);
  const summary = {
    who: peopleText(policy.subjects, t, subjectText),
    rate:
      view.calls === 1
        ? t('callLimitOneCall', { period })
        : t('callLimitCalls', { calls: view.calls, period }),
    tools:
      policy.targets === undefined || policy.targets === 'all'
        ? t('callLimitAllTools')
        : t('callLimitTools', { tools: list(policy.targets) }),
  };
  return view.except.length === 0
    ? t('callLimitSummary', summary)
    : t('callLimitSummaryExcept', {
        ...summary,
        people: peopleText(view.except, t, subjectText),
      });
}

/**
 * Who a spending limit covers and whether they share the total, the amount and period, which tools, what happens over
 * it, the time zone its periods follow, and who it leaves out.
 */
export function spendingText(
  view: Extract<OtherPolicyView, { kind: 'spending' }>,
  policy: Covered,
  t: PermissionsTranslate,
  subjectText: SubjectText
): string {
  const sentence = t('spendingSummary', {
    who: peopleText(policy.subjects, t, subjectText),
    total: t(view.total === 'each' ? 'spendingEach' : 'spendingTogether'),
    amount: formatMoney(view.amount, view.currency),
    period: t(view.per === 'day' ? 'spendingDay' : 'spendingMonth'),
    tools:
      policy.targets === undefined || policy.targets === 'all'
        ? t('spendingAllTools')
        : t('callLimitTools', { tools: list(policy.targets) }),
    over: t(view.over === 'ask' ? 'spendingOverAsk' : 'spendingOverDeny'),
    zone: escapeInvisible(view.timeZone),
  });
  return view.except.length === 0
    ? sentence
    : `${sentence} ${t('spendingExcept', { people: peopleText(view.except, t, subjectText) })}`;
}

/** Who may connect to a provider or attach a tool, and what that covers when it is not everything. */
export function availabilityText(
  view: Extract<OtherPolicyView, { kind: 'availability' }>,
  policy: Pick<PolicyInfo, 'targets'>,
  t: PermissionsTranslate,
  subjectText: SubjectText
): string {
  const people = view.people
    .map((entry) =>
      subjectText(
        'role' in entry ? { type: 'role', id: entry.role } : { type: 'user', id: entry.user }
      )
    )
    .join(', ');
  const actions = view.actions
    .map((action) =>
      action === 'connect'
        ? t('availabilityConnect')
        : action === 'attach'
          ? t('availabilityAttach')
          : escapeInvisible(action)
    )
    .join(t('availabilityJoin'));
  return [
    t(view.list === 'only' ? 'availabilityOnly' : 'availabilityExcept', { people, actions }),
    ...(view.providers === undefined
      ? []
      : [t('availabilityProviders', { providers: list(view.providers) })]),
    ...(policy.targets === undefined || policy.targets === 'all'
      ? []
      : [t('availabilityTools', { tools: list(policy.targets) })]),
  ].join(' ');
}
