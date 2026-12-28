/**
 * The fields the limit and availability forms share: a labelled choice, the callers a policy names, and the tools it
 * covers. Every control is a native one with a visible label.
 */
import { useId } from 'react';
import type { ReactNode } from 'react';

import type {
  PoliciesController,
  PolicySubject,
  RoleOption,
  ToolInfo,
} from '../permissions-types.js';
import type { ToolSpend } from '../tool-spend.js';
import { escapeInvisible } from './format-json.js';
import { NO_PICK } from './limit-form-model.js';
import type { SubjectPick } from './limit-form-model.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { useNc } from './slots.js';

/** A labelled select, with its error under it. */
export function Choice({
  label,
  value,
  options,
  placeholder,
  error,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly placeholder?: string | undefined;
  readonly error?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly onChange: (value: string) => void;
}) {
  const { Label, Select } = useNc();
  const id = useId();
  return (
    <div className="nc-field">
      <Label htmlFor={id}>{label}</Label>
      <Select
        id={id}
        value={value}
        options={options}
        {...(placeholder === undefined ? {} : { placeholder })}
        {...(disabled === true ? { disabled: true } : {})}
        {...(error === undefined ? {} : { 'aria-invalid': true })}
        onValueChange={onChange}
      />
      {error === undefined ? null : (
        <p role="alert" className="nc-field-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** A labelled checkbox. */
export function Tick({
  checked,
  onChange,
  children,
}: {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly children: ReactNode;
}) {
  const { Checkbox, Label } = useNc();
  return (
    <Label>
      <Checkbox
        checked={checked}
        onChange={(event) => {
          onChange(event.currentTarget.checked);
        }}
      />{' '}
      {children}
    </Label>
  );
}

/** The roles a picker offers: those of the table's columns, which hold the host's and the directory's. */
export function roleOptions(controller: PoliciesController): readonly RoleOption[] {
  return (controller.matrix?.columns ?? []).flatMap((column) =>
    column.subject.type === 'role' && column.subject.id !== undefined
      ? [{ id: column.subject.id, label: column.label }]
      : []
  );
}

/**
 * The callers chosen, each with a remove button, and a picker that adds one. `types` are the subject types offered;
 * a role is chosen from `roles` where any are known, and every other id is typed.
 */
export function SubjectsField({
  legend,
  types,
  subjects,
  pick,
  roles,
  error,
  pickError,
  t,
  subjectText,
  onChange,
  onPick,
}: {
  readonly legend: string;
  readonly types: readonly string[];
  readonly subjects: readonly PolicySubject[];
  readonly pick: SubjectPick;
  readonly roles: readonly RoleOption[];
  readonly error?: string | undefined;
  readonly pickError?: string | undefined;
  readonly t: PermissionsTranslate;
  readonly subjectText: (subject: PolicySubject) => string;
  readonly onChange: (subjects: readonly PolicySubject[]) => void;
  readonly onPick: (pick: SubjectPick) => void;
}) {
  const { Button, Input } = useNc();
  const typeLabel = (type: string): string =>
    type === 'organization'
      ? t('callLimitEveryone')
      : type === 'role'
        ? t('subjectType_role')
        : type === 'user'
          ? t('subjectType_user')
          : type === 'agent'
            ? t('subjectType_agent')
            : t('subjectType_service');
  const picked: PolicySubject | undefined =
    pick.type === 'organization'
      ? { type: 'organization' }
      : pick.id.trim() === ''
        ? undefined
        : { type: pick.type, id: pick.id.trim() };
  const add = (): void => {
    if (picked === undefined) return;
    if (!subjects.some((s) => s.type === picked.type && s.id === picked.id))
      onChange([...subjects, picked]);
    onPick({ type: pick.type, id: '' });
  };
  return (
    <fieldset className="nc-perm-fieldset">
      <legend>{legend}</legend>
      {subjects.length === 0 ? null : (
        <ul className="nc-perm-list">
          {subjects.map((subject) => (
            <li key={`${subject.type}:${subject.id ?? ''}`}>
              {subjectText(subject)}{' '}
              <Button
                type="button"
                variant="link"
                aria-label={t('subjectRemove', { subject: subjectText(subject) })}
                onClick={() => {
                  onChange(subjects.filter((s) => s !== subject));
                }}
              >
                {t('subjectRemoveShort')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Choice
        label={t('subjectPickType', { field: legend })}
        value={pick.type}
        options={types.map((type) => ({ value: type, label: typeLabel(type) }))}
        onChange={(type) => {
          onPick({ ...NO_PICK, type });
        }}
      />
      {pick.type === 'organization' ? null : pick.type === 'role' && roles.length > 0 ? (
        <Choice
          label={t('subjectPickRole', { field: legend })}
          value={pick.id}
          placeholder={t('subjectPickRolePlaceholder')}
          options={roles.map((role) => ({
            value: role.id,
            label: escapeInvisible(role.label ?? role.id),
          }))}
          onChange={(id) => {
            onPick({ type: pick.type, id });
          }}
        />
      ) : (
        <Input
          variant="code"
          label={t('subjectPickId', { field: legend })}
          value={pick.id}
          onChange={(event) => {
            onPick({ type: pick.type, id: event.currentTarget.value });
          }}
        />
      )}
      <Button type="button" variant="secondary" disabled={picked === undefined} onClick={add}>
        {t('subjectAddTo', { field: legend })}
      </Button>
      {[error, pickError].map((text) =>
        text === undefined ? null : (
          <p key={text} role="alert" className="nc-field-error">
            {text}
          </p>
        )
      )}
    </fieldset>
  );
}

/** A tool the forms can name. `listed` is false for one a policy names that no list holds. */
export interface ToolChoice {
  readonly toolRef: string;
  readonly listed: boolean;
  readonly builtIn: boolean;
  readonly spend?: ToolSpend;
  /** The tool declares how it spends, in a form this version cannot read. */
  readonly spendUnreadable?: boolean;
}

/** Whether a tool says how it spends, readably or not: only such a tool is chosen for a spending limit. */
export const declaresSpend = (choice: ToolChoice): boolean =>
  choice.spend !== undefined || choice.spendUnreadable === true;

/** The registered tools and, where the service lists them, those it provides itself; each reference once. */
export function toolChoices(controller: PoliciesController): readonly ToolChoice[] {
  const all: readonly ToolInfo[] = [...controller.tools, ...(controller.builtInTools ?? [])];
  const seen = new Map<string, ToolChoice>();
  for (const tool of all)
    if (!seen.has(tool.toolRef))
      seen.set(tool.toolRef, {
        toolRef: tool.toolRef,
        listed: true,
        builtIn: tool.builtIn === true,
        ...(tool.spend === undefined ? {} : { spend: tool.spend }),
        ...(tool.spendUnreadable === true ? { spendUnreadable: true } : {}),
      });
  return [...seen.values()];
}

/** How a tool spends, in words: where the amount is, in what unit, and where its currency is. */
export function spendText(spend: ToolSpend, t: PermissionsTranslate): string {
  return t('toolSpendText', {
    amount: escapeInvisible(spend.amount.path),
    unit: t(spend.amount.unit === 'minor' ? 'toolSpendMinor' : 'toolSpendMajor'),
    currency:
      'fixed' in spend.currency
        ? escapeInvisible(spend.currency.fixed)
        : t('toolSpendCurrencyAt', { path: escapeInvisible(spend.currency.path) }),
  });
}

/**
 * All tools, or those ticked. With `spendingOnly`, only tools that declare how they spend are offered. A tool the policy
 * already names stays in the list, ticked, whatever it says, so that it is never dropped unseen.
 */
export function ToolsField({
  mode,
  chosen,
  choices,
  spendingOnly,
  allLabel,
  error,
  t,
  onMode,
  onChosen,
}: {
  readonly mode: 'all' | 'named';
  readonly chosen: readonly string[];
  readonly choices: readonly ToolChoice[];
  readonly spendingOnly: boolean;
  readonly allLabel: string;
  readonly error?: string | undefined;
  readonly t: PermissionsTranslate;
  readonly onMode: (mode: 'all' | 'named') => void;
  readonly onChosen: (tools: readonly string[]) => void;
}) {
  const offered = [
    ...choices.filter((c) => !spendingOnly || declaresSpend(c) || chosen.includes(c.toolRef)),
    ...chosen
      .filter((ref) => !choices.some((c) => c.toolRef === ref))
      .map((toolRef): ToolChoice => ({ toolRef, listed: false, builtIn: false })),
  ];
  return (
    <fieldset className="nc-perm-fieldset">
      <legend>{t('toolsFieldLegend')}</legend>
      <Choice
        label={t('toolsFieldMode')}
        value={mode}
        options={[
          { value: 'all', label: allLabel },
          { value: 'named', label: t('toolsFieldNamed') },
        ]}
        onChange={(value) => {
          onMode(value === 'named' ? 'named' : 'all');
        }}
      />
      {mode === 'all' ? null : offered.length === 0 ? (
        <p className="nc-muted">{t(spendingOnly ? 'toolsFieldNoneSpend' : 'toolsFieldNone')}</p>
      ) : (
        <ul className="nc-perm-list">
          {offered.map((choice) => (
            <li key={choice.toolRef}>
              <Tick
                checked={chosen.includes(choice.toolRef)}
                onChange={(checked) => {
                  onChosen(
                    checked
                      ? [...chosen, choice.toolRef]
                      : chosen.filter((ref) => ref !== choice.toolRef)
                  );
                }}
              >
                <code>{escapeInvisible(choice.toolRef)}</code>
              </Tick>
              {choice.builtIn ? (
                <span className="nc-perm-meta">
                  {t('toolsFieldBuiltIn')}
                  {spendingOnly && choice.spend !== undefined
                    ? ` ${spendText(choice.spend, t)}`
                    : ''}
                </span>
              ) : null}
              {!choice.listed ? (
                <span className="nc-perm-meta">{t('toolsFieldNotListed')}</span>
              ) : spendingOnly && choice.spendUnreadable === true ? (
                <span className="nc-perm-meta">{t('toolsFieldSpendUnreadable')}</span>
              ) : spendingOnly && choice.spend === undefined ? (
                <span className="nc-perm-meta">{t('toolsFieldNoSpend')}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error === undefined ? null : (
        <p role="alert" className="nc-field-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
