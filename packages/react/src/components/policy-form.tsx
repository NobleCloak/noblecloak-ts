/**
 * What the limit and availability forms share around their fields: saving a draft, saving and publishing, what a
 * refusal says, and what happens when somebody else changed the policy meanwhile. The fields typed stay as they are
 * through a refusal that leaves authoring on; one that turns it off (a 403 for the caller) closes the form.
 */
import { useId, useRef, useState } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';

import { precondition } from '../permissions-errors.js';
import { otherViewOf } from '../permissions-parse.js';
import type {
  PermissionsError,
  PoliciesController,
  PolicyInfo,
  PolicyWorkingCopy,
} from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { PermissionsErrorAlert } from './permissions-parts.js';
import { useNc } from './slots.js';

/** A refused write: the service's reason for a plan that lacks the form, and otherwise the module's sentence. */
export function SectionError({
  error,
  t,
  onSignIn,
  children,
}: {
  readonly error: PermissionsError;
  readonly t: PermissionsTranslate;
  readonly onSignIn?: (() => void) | undefined;
  readonly children?: ReactNode;
}) {
  const { Alert } = useNc();
  if (error.code !== 'entitlement_required')
    return (
      <PermissionsErrorAlert error={error} t={t} context="write" onSignIn={onSignIn}>
        {children}
      </PermissionsErrorAlert>
    );
  return (
    <Alert variant="danger" role="alert" className="nc-error">
      <p>{t('errorEntitlement', { detail: escapeInvisible(error.detail ?? error.title) })}</p>
      {children}
    </Alert>
  );
}

export interface PolicyFormProps {
  readonly controller: PoliciesController;
  readonly t: PermissionsTranslate;
  /** The newest version of the policy being edited; absent for a new one. */
  readonly editing?: PolicyInfo | undefined;
  readonly heading: string;
  /** What the fields say, or `undefined` while something in them cannot be read. */
  readonly write: PolicyWorkingCopy | undefined;
  /** True when something stops a save; the fields then show what. */
  readonly blocked: boolean;
  /** Called on a save that `blocked` stops. */
  readonly onAttempt: () => void;
  /** What the policy will do, in words. */
  readonly sentence: string | undefined;
  /** The sentence of another version of this policy. */
  readonly sentenceOf: (policy: PolicyInfo) => string;
  readonly notes?: ReactNode;
  readonly onDone: (message: string) => void;
  readonly onCancel: () => void;
  readonly onSignIn?: (() => void) | undefined;
  readonly children: ReactNode;
}

export function PolicyForm({
  controller,
  t,
  editing,
  heading,
  write,
  blocked,
  onAttempt,
  sentence,
  sentenceOf,
  notes,
  onDone,
  onCancel,
  onSignIn,
  children,
}: PolicyFormProps) {
  const { Button } = useNc();
  const headingId = useId();
  /** The version a save is checked against: the one opened, then what this form saved or read again. */
  const [seen, setSeen] = useState(editing);
  const [latest, setLatest] = useState<PolicyInfo | undefined>(undefined);
  const [failure, setFailure] = useState<PermissionsError | undefined>(undefined);
  const [unpublished, setUnpublished] = useState(false);
  const [saving, setSaving] = useState(false);
  /** What the submit that is being handled asked for. */
  const publishing = useRef(false);

  const save = async (publish: boolean): Promise<void> => {
    onAttempt();
    if (blocked || write === undefined) return;
    setSaving(true);
    setFailure(undefined);
    setUnpublished(false);
    // No field shows the description: it is that of the version written over, which may be newer than the one opened.
    const saved =
      seen === undefined
        ? await controller.create(write)
        : await controller.update(seen.id, seen, {
            ...write,
            ...(seen.description === undefined ? {} : { description: seen.description }),
          });
    if (!saved.ok) {
      setSaving(false);
      setFailure(saved.error);
      return;
    }
    // From here on the form edits the draft it just saved.
    setSeen(saved.policy);
    setLatest(undefined);
    const name = escapeInvisible(saved.policy.name ?? saved.policy.id);
    if (!publish) {
      setSaving(false);
      onDone(t('sectionSaved', { name }));
      return;
    }
    const published = await controller.publish(saved.policy.id, saved.policy);
    setSaving(false);
    if (published.ok) {
      onDone(t('sectionPublished', { name }));
      return;
    }
    setUnpublished(true);
    setFailure(published.error);
  };

  const readLatest = async (): Promise<void> => {
    if (seen === undefined) return;
    const read = await controller.latest(seen.id);
    if (!read.ok) {
      setFailure(read.error);
      return;
    }
    // A version this form cannot read in full is never written over.
    if (otherViewOf(read.policy).kind === 'opaque') {
      setFailure(precondition('config_not_known'));
      return;
    }
    setSeen(read.policy);
    setLatest(read.policy);
    setFailure(undefined);
  };

  return (
    <section className="nc-perm-form" aria-labelledby={headingId}>
      <h4 id={headingId}>{heading}</h4>
      <form
        noValidate
        onSubmit={(event: SyntheticEvent) => {
          event.preventDefault();
          const publish = publishing.current;
          publishing.current = false;
          void save(publish);
        }}
      >
        {children}
        <p role="status" className="nc-perm-sentence">
          {sentence ?? t('sectionSentenceIncomplete')}
        </p>
        {notes}
        {failure === undefined ? null : (
          <SectionError error={failure} t={t} onSignIn={onSignIn}>
            {unpublished ? <p>{t('sectionSavedNotPublished')}</p> : null}
          </SectionError>
        )}
        {failure?.code === 'draft_changed' && seen !== undefined ? (
          <Button type="button" variant="secondary" onClick={() => void readLatest()}>
            {t('sectionReadLatest')}
          </Button>
        ) : null}
        {latest === undefined ? null : (
          <p role="status">
            {t('sectionLatest', { sentence: sentenceOf(latest) })}
            {write === undefined || (latest.name ?? '') === (write.name ?? '')
              ? null
              : ` ${
                  latest.name === undefined || latest.name === ''
                    ? t('sectionLatestUnnamed')
                    : t('sectionLatestName', { name: escapeInvisible(latest.name) })
                }`}
          </p>
        )}
        <div className="nc-perm-actions">
          <Button type="submit" variant="secondary" disabled={saving}>
            {t('sectionSaveDraft')}
          </Button>
          {controller.authoring.canPublish ? (
            <Button
              type="submit"
              disabled={saving}
              onClick={() => {
                publishing.current = true;
              }}
            >
              {t('sectionSavePublish')}
            </Button>
          ) : null}
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t('sectionCancel')}
          </Button>
        </div>
      </form>
    </section>
  );
}
