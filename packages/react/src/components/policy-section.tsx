/**
 * A section that lists the organisation's policies of some kinds, each with its state and one sentence, and where the
 * module may author them lets an administrator edit, publish, discard and retire them. The limit and availability
 * sections are this one with their own sentences and forms. A version that cannot be read in full, the listed one or
 * a pending draft, is shown as it was sent, and is not edited or published.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { precondition } from '../permissions-errors.js';
import { isOrganisationOnly, isOrganisationPolicy, otherViewOf } from '../permissions-parse.js';
import type {
  OtherPolicyView,
  PermissionsError,
  PoliciesController,
  PolicyInfo,
} from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { permissionsErrorText, policyName } from './permissions-parts.js';
import { SectionError } from './policy-form.js';
import { useNc } from './slots.js';

/** What a section's form is opened with: a policy to edit, or a new one with `preset` filled in. */
export interface FormTarget<P> {
  readonly editing?: PolicyInfo;
  readonly view?: OtherPolicyView;
  readonly preset?: P;
}

interface Row {
  readonly id: string;
  /** The list's row: the published version, or the draft of a policy never published. */
  readonly policy: PolicyInfo;
  readonly view: OtherPolicyView;
  /** The pending draft, where one is known. */
  readonly draft?: PolicyInfo;
}

/**
 * What is shown of a policy that cannot be read: its configuration, with whom and what it covers where either has a
 * member the module does not know, and for availability the subjects other than the organisation and the tools named.
 */
function asSent(policy: PolicyInfo): unknown {
  if (policy.unknownScope !== undefined) return { ...policy.unknownScope, config: policy.config };
  if (policy.kind !== 'availability') return policy.config;
  const scope = {
    ...(isOrganisationOnly(policy.subjects) ? {} : { subjects: policy.subjects }),
    ...(Array.isArray(policy.targets) ? { targets: policy.targets } : {}),
  };
  return Object.keys(scope).length === 0 ? policy.config : { ...scope, config: policy.config };
}

/** One draft of one policy, as the reads of drafts are remembered. */
const draftKey = (policy: PolicyInfo): string => `${String(policy.draftVersion)}:${policy.id}`;

/** The organisation's policies of `kinds`: those listed, and the drafts written here that no list shows yet. */
export function sectionRows(controller: PoliciesController, kinds: readonly string[]): Row[] {
  const drafts = controller.limitDrafts ?? [];
  const rows: Row[] = controller.others.policies
    .map((entry) => entry.policy)
    .filter((policy) => kinds.includes(policy.kind) && isOrganisationPolicy(policy))
    .map((policy) => {
      const draft = drafts.find((d) => d.policyId === policy.id)?.policy;
      return {
        id: policy.id,
        policy,
        view: otherViewOf(policy),
        ...(policy.state === 'draft'
          ? { draft: draft ?? policy }
          : draft === undefined
            ? {}
            : { draft }),
      };
    });
  for (const { policyId, policy } of drafts)
    if (kinds.includes(policy.kind) && !rows.some((row) => row.id === policyId))
      rows.push({ id: policyId, policy, view: otherViewOf(policy), draft: policy });
  return rows;
}

export interface PolicySectionProps<P> {
  readonly controller: PoliciesController;
  readonly t: PermissionsTranslate;
  readonly heading: string;
  readonly newLabel: string;
  readonly emptyText: string;
  readonly kinds: readonly string[];
  /** One sentence for a policy whose configuration can be read. */
  readonly sentence: (view: OtherPolicyView, policy: PolicyInfo) => string;
  /** What to say before `policy` is published, beyond the question. */
  readonly beforePublish?: (policy: PolicyInfo) => string | undefined;
  /** Shown under a published row. */
  readonly details?: (policy: PolicyInfo, view: OtherPolicyView) => ReactNode;
  /** Rows of the list that are not policies. `open` opens the form with a preset. */
  readonly extraRows?: (open: ((preset: P) => void) | undefined) => ReactNode;
  readonly footer?: ReactNode;
  readonly form: (
    target: FormTarget<P>,
    done: (message: string) => void,
    cancel: () => void
  ) => ReactNode;
  readonly onSignIn?: (() => void) | undefined;
  /** The section is mounted and not shown: an open confirmation is closed. */
  readonly hidden?: boolean | undefined;
}

type Ask =
  | { readonly kind: 'publish'; readonly row: Row; readonly draft: PolicyInfo }
  | { readonly kind: 'discard'; readonly row: Row; readonly draft: PolicyInfo }
  | { readonly kind: 'retire'; readonly row: Row };

export function PolicySection<P>({
  controller,
  t,
  heading,
  newLabel,
  emptyText,
  kinds,
  sentence,
  beforePublish,
  details,
  extraRows,
  footer,
  form,
  onSignIn,
  hidden,
}: PolicySectionProps<P>) {
  const { Badge, Button, ConfirmDialog } = useNc();
  const headingId = useId();
  const [open, setOpen] = useState<(FormTarget<P> & { readonly key: number }) | undefined>(
    undefined
  );
  const opened = useRef(0);
  const [ask, setAsk] = useState<Ask | undefined>(undefined);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState<PermissionsError | undefined>(undefined);
  // A modal dialog under a hidden ancestor is not seen and may still hold the page, so the question is dropped.
  if (hidden === true && ask !== undefined) setAsk(undefined);
  const readOnly = controller.authoring.readOnly;
  const rows = sectionRows(controller, kinds);

  // A list row says only that a published policy has a newer draft: the draft is read, once each time a row starts to
  // wait for it, so it can be shown, published or discarded. A read that fails is said on the row, which offers it
  // again.
  const read = useRef(new Set<string>());
  const [draftFailures, setDraftFailures] = useState<ReadonlyMap<string, PermissionsError>>(
    new Map()
  );
  const unread = readOnly
    ? []
    : rows
        .filter((row) => row.draft === undefined && row.policy.draftVersion !== undefined)
        .map((row) => draftKey(row.policy));
  const unreadKey = unread.join('\n');
  const latest = controller.latest;
  const readDraft = useCallback(
    async (key: string): Promise<void> => {
      const note = (error?: PermissionsError): void => {
        setDraftFailures((held) => {
          const next = new Map(held);
          if (error === undefined) next.delete(key);
          else next.set(key, error);
          return next;
        });
      };
      note();
      const result = await latest(key.slice(key.indexOf(':') + 1));
      if (!result.ok) note(result.error);
    },
    [latest]
  );
  useEffect(() => {
    const waiting = unreadKey === '' ? [] : unreadKey.split('\n');
    // A key no row waits for is forgotten: a draft discarded may be written again under the same version.
    for (const key of read.current) if (!waiting.includes(key)) read.current.delete(key);
    for (const key of waiting) {
      if (read.current.has(key)) continue;
      read.current.add(key);
      void readDraft(key);
    }
  }, [unreadKey, readDraft]);

  const show = (target: FormTarget<P>): void => {
    opened.current += 1;
    setMessage('');
    setFailure(undefined);
    setOpen({ ...target, key: opened.current });
  };

  const edit = async (row: Row): Promise<void> => {
    setMessage('');
    setFailure(undefined);
    const newest = await controller.latest(row.id);
    if (!newest.ok) {
      setFailure(newest.error);
      return;
    }
    const view = otherViewOf(newest.policy);
    // The newest version may hold something the listed one did not: it is then not opened, so never written over.
    if (view.kind === 'opaque') {
      setFailure(precondition('config_not_known'));
      return;
    }
    show({ editing: newest.policy, view });
  };

  const confirm = async (what: Ask): Promise<void> => {
    setMessage('');
    setFailure(undefined);
    const name = policyName(what.row.policy, t);
    const result =
      what.kind === 'publish'
        ? await controller.publish(what.row.id, what.draft)
        : what.kind === 'discard'
          ? await controller.discardDraft(what.row.id, what.draft)
          : await controller.retire(what.row.id);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    setMessage(
      what.kind === 'publish'
        ? t('sectionPublished', { name })
        : what.kind === 'retire'
          ? t('retired', { name })
          : 'deleted' in result && result.deleted
            ? t('discardedNeverPublished', { name })
            : t('discarded', { name })
    );
  };

  const title = (what: Ask): string =>
    t(
      what.kind === 'publish'
        ? 'sectionPublishTitle'
        : what.kind === 'discard'
          ? 'sectionDiscardTitle'
          : 'sectionRetireTitle',
      { name: policyName(what.row.policy, t) }
    );
  const description = (what: Ask): string =>
    what.kind === 'publish'
      ? [sentence(otherViewOf(what.draft), what.draft), beforePublish?.(what.draft)]
          .filter((part) => part !== undefined)
          .join(' ')
      : t(what.kind === 'discard' ? 'sectionDiscardText' : 'sectionRetireText');
  const confirmLabel = (what: Ask): string =>
    t(
      what.kind === 'publish'
        ? 'sectionPublishConfirm'
        : what.kind === 'discard'
          ? 'sectionDiscardConfirm'
          : 'sectionRetireConfirm'
    );

  return (
    <section className="nc-perm-panel nc-perm-section" aria-labelledby={headingId}>
      <h3 id={headingId}>{heading}</h3>
      {readOnly ? null : (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            show({});
          }}
        >
          {newLabel}
        </Button>
      )}
      {controller.others.status === 'error' ? (
        <p role="status">
          {t('otherPoliciesError')}{' '}
          {controller.others.error === undefined
            ? ''
            : permissionsErrorText(controller.others.error, t)}
        </p>
      ) : controller.others.status !== 'ready' ? (
        <p aria-busy="true">{t('loading')}</p>
      ) : null}
      <ul className="nc-perm-list">
        {extraRows?.(
          readOnly
            ? undefined
            : (preset) => {
                show({ preset });
              }
        )}
        {rows.map((row) => {
          const { policy, view, draft } = row;
          const name = policyName(policy, t);
          const readable = view.kind !== 'opaque';
          const published = policy.state === 'published';
          const changed = published && (draft !== undefined || policy.draftVersion !== undefined);
          const busy = controller.busy.has(row.id);
          const draftFailure =
            draft === undefined ? draftFailures.get(draftKey(policy)) : undefined;
          return (
            <li key={row.id}>
              <strong>{name}</strong>{' '}
              <Badge variant={published && !changed ? 'neutral' : 'warning'}>
                {changed
                  ? t('sectionStateChanged')
                  : published
                    ? t('sectionStatePublished')
                    : policy.state === 'draft'
                      ? t('sectionStateDraft')
                      : t('sectionStateUnknown')}
              </Badge>
              {readable ? (
                <p>{sentence(view, policy)}</p>
              ) : (
                <>
                  <p>{t('sectionUnreadable')}</p>
                  <pre className="nc-perm-json">
                    {escapeInvisible(JSON.stringify(asSent(policy), null, 2))}
                  </pre>
                </>
              )}
              {!changed || draft === undefined ? null : otherViewOf(draft).kind !== 'opaque' ? (
                <p className="nc-muted">
                  {t('sectionDraftSays', { sentence: sentence(otherViewOf(draft), draft) })}
                </p>
              ) : (
                <>
                  <p>{t('sectionDraftUnreadable')}</p>
                  <pre className="nc-perm-json">
                    {escapeInvisible(JSON.stringify(asSent(draft), null, 2))}
                  </pre>
                </>
              )}
              {draftFailure === undefined ? null : (
                <div role="status">
                  <p>
                    {t('sectionDraftUnread')} {permissionsErrorText(draftFailure, t)}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={t('sectionDraftReadNamed', { name })}
                    onClick={() => void readDraft(draftKey(policy))}
                  >
                    {t('sectionDraftRead')}
                  </Button>
                </div>
              )}
              {policy.unenforcedTargets.map((tool) => (
                <p key={tool}>{t('unenforcedTarget', { tool: escapeInvisible(tool) })}</p>
              ))}
              {published && readable ? details?.(policy, view) : null}
              {readOnly ? null : (
                <div className="nc-perm-actions">
                  {readable ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      aria-label={t('sectionEditNamed', { name })}
                      onClick={() => void edit(row)}
                    >
                      {t('sectionEdit')}
                    </Button>
                  ) : null}
                  {controller.authoring.canPublish &&
                  draft !== undefined &&
                  otherViewOf(draft).kind !== 'opaque' ? (
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setAsk({ kind: 'publish', row, draft });
                      }}
                    >
                      {t('draftPublish', { name })}
                    </Button>
                  ) : null}
                  {controller.authoring.canRetire && draft !== undefined ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        setAsk({ kind: 'discard', row, draft });
                      }}
                    >
                      {t('discardDraftNamed', { name })}
                    </Button>
                  ) : null}
                  {controller.authoring.canRetire && published ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      aria-label={t('sectionRetireNamed', { name })}
                      onClick={() => {
                        setAsk({ kind: 'retire', row });
                      }}
                    >
                      {t('sectionRetire')}
                    </Button>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && controller.others.status === 'ready' ? (
        <p className="nc-muted">{emptyText}</p>
      ) : null}
      {footer}
      <p role="status">{message}</p>
      {failure === undefined ? null : <SectionError error={failure} t={t} onSignIn={onSignIn} />}
      {open === undefined || readOnly ? null : (
        <div key={open.key}>
          {form(
            open,
            (said) => {
              setOpen(undefined);
              setMessage(said);
            },
            () => {
              setOpen(undefined);
            }
          )}
        </div>
      )}
      <ConfirmDialog
        open={ask !== undefined}
        onOpenChange={(next) => {
          if (!next) setAsk(undefined);
        }}
        title={ask === undefined ? '' : title(ask)}
        description={ask === undefined ? '' : description(ask)}
        confirmLabel={ask === undefined ? '' : confirmLabel(ask)}
        cancelLabel={t('sectionCancel')}
        onConfirm={async () => {
          if (ask !== undefined) await confirm(ask);
        }}
      />
    </section>
  );
}
