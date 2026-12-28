/**
 * "Who may connect or attach": the organisation's `availability` policies (contract rev 23), listed and written as the
 * limits are. A policy says which people may connect to a tool provider, attach a tool to an agent or a workflow, or
 * both: only those listed, or everyone but those listed.
 */
import { useState } from 'react';

import { otherViewOf } from '../permissions-parse.js';
import type {
  AvailabilityEntry,
  OtherPolicyView,
  PoliciesController,
  PolicyInfo,
  PolicySubject,
  PolicyWorkingCopy,
} from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import {
  Choice,
  SubjectsField,
  Tick,
  ToolsField,
  roleOptions,
  toolChoices,
} from './limit-fields.js';
import type { SubjectPick } from './limit-form-model.js';
import { availabilityText } from './limit-sentences.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { policyName } from './permissions-parts.js';
import { PolicyForm } from './policy-form.js';
import { PolicySection } from './policy-section.js';
import { useNc } from './slots.js';

type View = Extract<OtherPolicyView, { kind: 'availability' }>;

interface Fields {
  readonly actions: readonly string[];
  readonly providersMode: 'all' | 'named';
  readonly providers: readonly string[];
  readonly providerText: string;
  readonly toolsMode: 'all' | 'named';
  readonly tools: readonly string[];
  /** Nothing is chosen in advance: the two say opposite things. */
  readonly list: '' | 'only' | 'except';
  readonly people: readonly PolicySubject[];
  readonly pick: SubjectPick;
  readonly name: string;
}

const PERSON_PICK: SubjectPick = { type: 'role', id: '' };

const NEW_FIELDS: Fields = {
  actions: [],
  providersMode: 'all',
  providers: [],
  providerText: '',
  toolsMode: 'all',
  tools: [],
  list: '',
  people: [],
  pick: PERSON_PICK,
  name: '',
};

function fieldsOf(policy: PolicyInfo, view: View): Fields {
  const targets = policy.targets ?? 'all';
  return {
    ...NEW_FIELDS,
    actions: view.actions,
    providersMode: view.providers === undefined ? 'all' : 'named',
    providers: view.providers ?? [],
    toolsMode: targets === 'all' ? 'all' : 'named',
    tools: targets === 'all' ? [] : targets,
    list: view.list,
    people: view.people.map((entry) =>
      'role' in entry ? { type: 'role', id: entry.role } : { type: 'user', id: entry.user }
    ),
    name: policy.name ?? '',
  };
}

type FieldName = 'actions' | 'providers' | 'tools' | 'list' | 'people' | 'pick';

/** What the fields say, once every member can be read; `problems` is what stops a save. */
function build(fields: Fields) {
  const connect = fields.actions.includes('connect');
  const attach = fields.actions.includes('attach');
  const problems: Partial<Record<FieldName, keyof typeof PROBLEMS>> = {};
  if (fields.actions.length === 0) problems.actions = 'actions';
  if (connect && fields.providersMode === 'named' && fields.providers.length === 0)
    problems.providers = 'providers';
  if (connect && fields.providersMode === 'named' && fields.providerText.trim() !== '')
    problems.providers = 'providerText';
  if (attach && fields.toolsMode === 'named' && fields.tools.length === 0) problems.tools = 'tools';
  if (fields.list === '') problems.list = 'list';
  if (fields.people.length === 0) problems.people = 'people';
  if (fields.pick.id !== '') problems.pick = 'pick';
  if (Object.keys(problems).some((key) => key !== 'pick') || fields.list === '')
    return { problems };

  const providers = connect && fields.providersMode === 'named' ? [...fields.providers] : undefined;
  const people: AvailabilityEntry[] = fields.people.map((person) =>
    person.type === 'role' ? { role: person.id ?? '' } : { user: person.id ?? '' }
  );
  const view: View = {
    kind: 'availability',
    actions: fields.actions,
    ...(providers === undefined ? {} : { providers }),
    list: fields.list,
    people,
  };
  const write: PolicyWorkingCopy = {
    kind: 'availability',
    ...(fields.name === '' ? {} : { name: fields.name }),
    subjects: [{ type: 'organization' }],
    // Tools are what `attach` covers; the store leaves them out of a policy that only says who may connect.
    targets: attach && fields.toolsMode === 'named' ? fields.tools : 'all',
    config: {
      actions: [...fields.actions],
      ...(providers === undefined ? {} : { providers }),
      [fields.list]: people,
    },
  };
  return { problems, built: { view, write } };
}

const PROBLEMS = {
  actions: 'availabilityProblemActions',
  providers: 'availabilityProblemProviders',
  providerText: 'availabilityProblemProviderText',
  tools: 'limitProblemTools',
  list: 'availabilityProblemList',
  people: 'availabilityProblemPeople',
  pick: 'limitProblemPick',
} as const;

function AvailabilityForm({
  controller,
  t,
  subjectText,
  initial,
  editing,
  onDone,
  onCancel,
  onSignIn,
}: {
  readonly controller: PoliciesController;
  readonly t: PermissionsTranslate;
  readonly subjectText: (subject: PolicySubject) => string;
  readonly initial: Fields;
  readonly editing?: PolicyInfo | undefined;
  readonly onDone: (message: string) => void;
  readonly onCancel: () => void;
  readonly onSignIn?: (() => void) | undefined;
}) {
  const { Button, Input } = useNc();
  const [fields, setFields] = useState(initial);
  const [attempted, setAttempted] = useState(false);
  const change = (patch: Partial<Fields>): void => {
    setFields((held) => ({ ...held, ...patch }));
  };
  const { problems, built } = build(fields);
  const problem = (field: FieldName): string | undefined => {
    const key = problems[field];
    return key === undefined || !attempted ? undefined : t(PROBLEMS[key]);
  };
  const action = (name: string, on: boolean): void => {
    change({
      actions: on ? [...fields.actions, name] : fields.actions.filter((held) => held !== name),
    });
  };
  /** The providers to tick: those of the registrations, by reference, and any the policy already names. */
  const providers = new Map<string, string[]>();
  for (const { ref, name } of controller.providers ?? [])
    providers.set(ref, [...(providers.get(ref) ?? []), name]);
  for (const ref of fields.providers) if (!providers.has(ref)) providers.set(ref, []);
  const actionsError = problem('actions');

  return (
    <PolicyForm
      controller={controller}
      t={t}
      editing={editing}
      heading={
        editing === undefined
          ? t('availabilityNewHeading')
          : t('limitEditHeading', { name: policyName(editing, t) })
      }
      write={built?.write}
      blocked={Object.keys(problems).length > 0}
      onAttempt={() => {
        setAttempted(true);
      }}
      sentence={
        built === undefined
          ? undefined
          : availabilityText(
              built.view,
              { targets: built.view.actions.includes('attach') ? built.write.targets : 'all' },
              t,
              subjectText
            )
      }
      sentenceOf={(policy) => describe(policy, t, subjectText)}
      onDone={onDone}
      onCancel={onCancel}
      onSignIn={onSignIn}
    >
      <fieldset className="nc-perm-fieldset">
        <legend>{t('availabilityFieldActions')}</legend>
        {(['connect', 'attach'] as const).map((name) => (
          <Tick
            key={name}
            checked={fields.actions.includes(name)}
            onChange={(on) => {
              action(name, on);
            }}
          >
            {t(name === 'connect' ? 'availabilityConnect' : 'availabilityAttach')}
          </Tick>
        ))}
        {actionsError === undefined ? null : (
          <p role="alert" className="nc-field-error">
            {actionsError}
          </p>
        )}
      </fieldset>
      {fields.actions.includes('connect') ? (
        <fieldset className="nc-perm-fieldset">
          <legend>{t('availabilityFieldProviders')}</legend>
          <Choice
            label={t('availabilityProviderMode')}
            value={fields.providersMode}
            options={[
              { value: 'all', label: t('availabilityEveryProvider') },
              { value: 'named', label: t('availabilityNamedProviders') },
            ]}
            onChange={(mode) => {
              change({ providersMode: mode === 'named' ? 'named' : 'all' });
            }}
          />
          {fields.providersMode === 'all' ? null : (
            <>
              <ul className="nc-perm-list">
                {[...providers].map(([ref, names]) => (
                  <li key={ref}>
                    <Tick
                      checked={fields.providers.includes(ref)}
                      onChange={(on) => {
                        change({
                          providers: on
                            ? [...fields.providers, ref]
                            : fields.providers.filter((held) => held !== ref),
                        });
                      }}
                    >
                      <code>{escapeInvisible(ref)}</code>
                      {names.length === 0 ? null : ` (${names.map(escapeInvisible).join(', ')})`}
                    </Tick>
                  </li>
                ))}
              </ul>
              <Input
                variant="code"
                label={t('availabilityOtherProvider')}
                value={fields.providerText}
                onChange={(event) => {
                  change({ providerText: event.currentTarget.value });
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={fields.providerText.trim() === ''}
                onClick={() => {
                  const ref = fields.providerText.trim();
                  change({
                    providers: fields.providers.includes(ref)
                      ? fields.providers
                      : [...fields.providers, ref],
                    providerText: '',
                  });
                }}
              >
                {t('availabilityAddProvider')}
              </Button>
            </>
          )}
          {problem('providers') === undefined ? null : (
            <p role="alert" className="nc-field-error">
              {problem('providers')}
            </p>
          )}
        </fieldset>
      ) : null}
      {fields.actions.includes('attach') ? (
        <ToolsField
          t={t}
          mode={fields.toolsMode}
          chosen={fields.tools}
          choices={toolChoices(controller)}
          spendingOnly={false}
          allLabel={t('targetsAll')}
          error={problem('tools')}
          onMode={(toolsMode) => {
            change({ toolsMode });
          }}
          onChosen={(tools) => {
            change({ tools });
          }}
        />
      ) : null}
      <Choice
        label={t('availabilityFieldList')}
        value={fields.list}
        placeholder={t('limitFieldTotalPlaceholder')}
        error={problem('list')}
        options={[
          { value: 'only', label: t('availabilityListOnly') },
          { value: 'except', label: t('availabilityListExcept') },
        ]}
        onChange={(list) => {
          change({ list: list === 'only' || list === 'except' ? list : '' });
        }}
      />
      <SubjectsField
        legend={t('availabilityFieldPeople')}
        types={['role', 'user']}
        subjects={fields.people}
        pick={fields.pick}
        roles={roleOptions(controller)}
        error={problem('people')}
        pickError={problem('pick')}
        t={t}
        subjectText={subjectText}
        onChange={(people) => {
          change({ people });
        }}
        onPick={(pick) => {
          change({ pick });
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

function describe(
  policy: PolicyInfo,
  t: PermissionsTranslate,
  subjectText: (subject: PolicySubject) => string
): string {
  const view = otherViewOf(policy);
  return view.kind === 'availability'
    ? availabilityText(view, policy, t, subjectText)
    : t('sectionUnreadable');
}

export function Availability({
  controller,
  t,
  subjectText,
  onSignIn,
  hidden,
}: {
  readonly controller: PoliciesController;
  readonly t: PermissionsTranslate;
  readonly subjectText: (subject: PolicySubject) => string;
  readonly onSignIn?: (() => void) | undefined;
  readonly hidden: boolean;
}) {
  if (controller.facts?.availability !== true) return null;
  return (
    <PolicySection<Fields>
      hidden={hidden}
      controller={controller}
      t={t}
      heading={t('availabilityHeading')}
      newLabel={t('availabilityNew')}
      emptyText={t('availabilityEmpty')}
      kinds={['availability']}
      sentence={(_view, policy) => describe(policy, t, subjectText)}
      form={(target, done, cancel) => (
        <AvailabilityForm
          controller={controller}
          t={t}
          subjectText={subjectText}
          editing={target.editing}
          initial={
            target.editing !== undefined && target.view?.kind === 'availability'
              ? fieldsOf(target.editing, target.view)
              : NEW_FIELDS
          }
          onDone={done}
          onCancel={cancel}
          onSignIn={onSignIn}
        />
      )}
      onSignIn={onSignIn}
    />
  );
}
