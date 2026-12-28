/**
 * The form of a call limit or a spending limit. It asks in order: calls or spending, who, each or together (spending),
 * which tools, how much, what happens over it, the exceptions, and a name. The sentence under it says what the policy
 * will do and changes as it is filled in.
 */
import { useState } from 'react';

import { otherViewOf } from '../permissions-parse.js';
import type { PoliciesController, PolicyInfo, PolicySubject } from '../permissions-types.js';
import {
  Choice,
  SubjectsField,
  ToolsField,
  declaresSpend,
  roleOptions,
  toolChoices,
} from './limit-fields.js';
import { buildLimit, coveringLimits } from './limit-form-model.js';
import type { FieldName, LimitFields, LimitKind } from './limit-form-model.js';
import { callLimitText, spendingText } from './limit-sentences.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { policyName } from './permissions-parts.js';
import { PolicyForm } from './policy-form.js';
import { useNc } from './slots.js';

const SUBJECT_TYPES = ['organization', 'role', 'user', 'agent', 'service'] as const;
const EXCEPT_TYPES = SUBJECT_TYPES.filter((type) => type !== 'organization');

export interface LimitFormProps {
  readonly controller: PoliciesController;
  readonly t: PermissionsTranslate;
  readonly subjectText: (subject: PolicySubject) => string;
  /** The kinds the service lists. */
  readonly kinds: readonly LimitKind[];
  readonly initial: LimitFields;
  readonly editing?: PolicyInfo | undefined;
  readonly onDone: (message: string) => void;
  readonly onCancel: () => void;
  readonly onSignIn?: (() => void) | undefined;
}

/** What to say about the published limits that cover the same callers and tools, where there are any. */
export function coveringText(
  covering: readonly PolicyInfo[],
  t: PermissionsTranslate
): string | undefined {
  return covering.length === 0
    ? undefined
    : t('limitCovering', { names: covering.map((policy) => policyName(policy, t)).join(', ') });
}

export function LimitForm({
  controller,
  t,
  subjectText,
  kinds,
  initial,
  editing,
  onDone,
  onCancel,
  onSignIn,
}: LimitFormProps) {
  const { Input } = useNc();
  const [fields, setFields] = useState(initial);
  const [attempted, setAttempted] = useState(false);
  const change = (patch: Partial<LimitFields>): void => {
    setFields((held) => ({ ...held, ...patch }));
  };
  const spending = fields.kind === 'spending';
  const { problems, built } = buildLimit(fields);
  // An amount that cannot be read is said at once; the rest once a save is tried.
  const problem = (field: FieldName): string | undefined => {
    const key = problems[field];
    const now = attempted || (field === 'amount' && fields.amount !== '');
    return key === undefined || !now ? undefined : t(key);
  };
  const errorProp = (field: FieldName): { error?: string } => {
    const text = problem(field);
    return text === undefined ? {} : { error: text };
  };
  const sentenceFor = (
    policy: {
      subjects: readonly PolicySubject[];
      targets?: 'all' | readonly string[];
    },
    view: NonNullable<typeof built>['view']
  ): string =>
    view.kind === 'spending'
      ? spendingText(view, policy, t, subjectText)
      : callLimitText(view, policy, t, subjectText);
  const covering =
    built === undefined
      ? undefined
      : coveringText(coveringLimits(built.write, controller.others, editing?.id), t);
  const roles = roleOptions(controller);
  const subjectFields = { roles, t, subjectText };

  return (
    <PolicyForm
      controller={controller}
      t={t}
      editing={editing}
      heading={
        editing === undefined
          ? t('limitNewHeading')
          : t('limitEditHeading', { name: policyName(editing, t) })
      }
      write={built?.write}
      blocked={Object.keys(problems).length > 0}
      onAttempt={() => {
        setAttempted(true);
      }}
      sentence={built === undefined ? undefined : sentenceFor(built.write, built.view)}
      sentenceOf={(policy) => describeLimit(policy, t, subjectText)}
      notes={
        <>
          {covering === undefined ? null : <p>{covering}</p>}
          {spending && fields.over === 'ask' ? <p>{t('limitNoteAsk')}</p> : null}
          {spending && fields.except.length > 0 ? <p>{t('limitNoteExcept')}</p> : null}
          {spending && editing !== undefined ? <p>{t('limitNoteNewTotal')}</p> : null}
        </>
      }
      onDone={onDone}
      onCancel={onCancel}
      onSignIn={onSignIn}
    >
      <Choice
        label={t('limitFieldKind')}
        value={fields.kind}
        disabled={editing !== undefined}
        options={kinds.map((kind) => ({
          value: kind,
          label: t(kind === 'spending' ? 'limitKindSpending' : 'limitKindCalls'),
        }))}
        onChange={(kind) => {
          if (kind !== 'spending') {
            change({ kind: 'call_limit' });
            return;
          }
          // A spending limit names only tools that say how they spend: any other ticked for calls is unticked.
          const spends = new Set(
            toolChoices(controller)
              .filter(declaresSpend)
              .map((choice) => choice.toolRef)
          );
          change({ kind: 'spending', tools: fields.tools.filter((ref) => spends.has(ref)) });
        }}
      />
      <SubjectsField
        {...subjectFields}
        legend={t('limitFieldWho')}
        types={SUBJECT_TYPES}
        subjects={fields.subjects}
        pick={fields.pick}
        error={problem('subjects')}
        pickError={problem('pick')}
        onChange={(subjects) => {
          change({ subjects });
        }}
        onPick={(pick) => {
          change({ pick });
        }}
      />
      {spending ? (
        <Choice
          label={t('limitFieldTotal')}
          value={fields.total}
          placeholder={t('limitFieldTotalPlaceholder')}
          error={problem('total')}
          options={[
            { value: 'each', label: t('limitTotalEach') },
            { value: 'together', label: t('limitTotalTogether') },
          ]}
          onChange={(total) => {
            change({ total: total === 'each' || total === 'together' ? total : '' });
          }}
        />
      ) : null}
      <ToolsField
        t={t}
        mode={fields.toolsMode}
        chosen={fields.tools}
        choices={toolChoices(controller)}
        spendingOnly={spending}
        allLabel={t(spending ? 'spendingAllTools' : 'callLimitAllTools')}
        error={problem('tools')}
        onMode={(toolsMode) => {
          change({ toolsMode });
        }}
        onChosen={(tools) => {
          change({ tools });
        }}
      />
      {spending ? (
        <>
          <Input
            inputMode="decimal"
            label={t('limitFieldAmount')}
            value={fields.amount}
            {...errorProp('amount')}
            onChange={(event) => {
              change({ amount: event.currentTarget.value });
            }}
          />
          <Input
            variant="code"
            label={t('limitFieldCurrency')}
            placeholder="USD"
            value={fields.currency}
            {...errorProp('currency')}
            onChange={(event) => {
              change({ currency: event.currentTarget.value.toUpperCase() });
            }}
          />
          <Choice
            label={t('limitFieldPeriod')}
            value={fields.spendPer}
            options={[
              { value: 'day', label: t('limitPeriodDay') },
              { value: 'month', label: t('limitPeriodMonth') },
            ]}
            onChange={(per) => {
              change({ spendPer: per === 'month' ? 'month' : 'day' });
            }}
          />
          <Input
            variant="code"
            label={t('limitFieldTimeZone')}
            value={fields.timeZone}
            {...errorProp('timeZone')}
            onChange={(event) => {
              change({ timeZone: event.currentTarget.value });
            }}
          />
          <Choice
            label={t('limitFieldOver')}
            value={fields.over}
            options={[
              { value: 'deny', label: t('limitOverDeny') },
              { value: 'ask', label: t('limitOverAsk') },
            ]}
            onChange={(over) => {
              change({ over: over === 'ask' ? 'ask' : 'deny' });
            }}
          />
        </>
      ) : (
        <>
          <Input
            inputMode="numeric"
            label={t('limitFieldCalls')}
            value={fields.calls}
            {...errorProp('calls')}
            onChange={(event) => {
              change({ calls: event.currentTarget.value });
            }}
          />
          <Choice
            label={t('limitFieldPer')}
            value={fields.callPer}
            options={[
              { value: 'minute', label: t('callLimitPerMinute') },
              { value: 'hour', label: t('callLimitPerHour') },
              { value: 'day', label: t('callLimitPerDay') },
            ]}
            onChange={(per) => {
              change({ callPer: per === 'hour' || per === 'day' ? per : 'minute' });
            }}
          />
          <p>{t('limitCallsOver')}</p>
        </>
      )}
      <SubjectsField
        {...subjectFields}
        legend={t('limitFieldExcept')}
        types={EXCEPT_TYPES}
        subjects={fields.except}
        pick={fields.exceptPick}
        pickError={problem('exceptPick')}
        onChange={(except) => {
          change({ except });
        }}
        onPick={(exceptPick) => {
          change({ exceptPick });
        }}
      />
      <Input
        label={t('limitFieldName')}
        value={fields.name}
        maxLength={200}
        onChange={(event) => {
          change({ name: event.currentTarget.value });
        }}
      />
    </PolicyForm>
  );
}

/** The sentence of a limit as read, or the line that says it cannot be read. */
export function describeLimit(
  policy: PolicyInfo,
  t: PermissionsTranslate,
  subjectText: (subject: PolicySubject) => string
): string {
  const view = otherViewOf(policy);
  if (view.kind === 'spending') return spendingText(view, policy, t, subjectText);
  if (view.kind === 'call_limit') return callLimitText(view, policy, t, subjectText);
  return t('sectionUnreadable');
}
