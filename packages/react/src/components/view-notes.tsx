/**
 * What an approval says about how its arguments are shown (contract rev 22): the fields withheld and masked, and that
 * its requester could not be matched to a member. It hides nothing itself: the service applies the view before it
 * answers, so what arrives is what is shown.
 */
import { escapeInvisible } from './format-json.js';
import type { Translate } from './labels.js';
import { Safe } from './safe.js';

/** A field of the arguments, by its path in the view, with the policy's description of it. */
interface NamedField {
  readonly path: string;
  readonly description: string | undefined;
}

export interface ArgumentsViewReading {
  readonly default: string;
  readonly withheld: readonly NamedField[];
  readonly masked: readonly NamedField[];
  readonly appliedBy: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readFields(value: unknown): readonly NamedField[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: NamedField[] = [];
  for (const entry of value as unknown[]) {
    if (!isRecord(entry) || typeof entry.path !== 'string') return undefined;
    const { description } = entry;
    out.push({
      path: entry.path,
      description: typeof description === 'string' ? description : undefined,
    });
  }
  return out;
}

/** `Approval.arguments_view` of a read, or undefined when it carries none that can be read. */
export function readArgumentsView(approval: object): ArgumentsViewReading | undefined {
  const value = (approval as { arguments_view?: unknown }).arguments_view;
  if (!isRecord(value)) return undefined;
  const withheld = readFields(value.withheld);
  const masked = readFields(value.masked);
  if (withheld === undefined || masked === undefined) return undefined;
  if (typeof value.default !== 'string' || typeof value.applied_by !== 'string') return undefined;
  return { default: value.default, withheld, masked, appliedBy: value.applied_by };
}

/**
 * Whether a read carries an `arguments_view` at all, readable or not: its `arguments` are then not the full call.
 */
export function hasArgumentsView(approval: object): boolean {
  const value = (approval as { arguments_view?: unknown }).arguments_view;
  return value !== undefined && value !== null;
}

function FieldList({ fields }: { readonly fields: readonly NamedField[] }) {
  return (
    <ul>
      {fields.map((field, index) => (
        <li key={`${String(index)}-${field.path}`}>
          <code>
            <Safe>{field.path}</Safe>
          </code>
          {field.description === undefined ? null : (
            <>
              {': '}
              <bdi>{escapeInvisible(field.description)}</bdi>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ViewNotes({ approval, t }: { readonly approval: object; readonly t: Translate }) {
  const view = readArgumentsView(approval);
  const { requester_match: match, state } = approval as {
    requester_match?: unknown;
    state?: unknown;
  };
  // Advice for someone about to answer, so it is not given on a request nobody can answer any more.
  const unmatched = match === 'none' && (state === undefined || state === 'pending');
  return (
    <>
      {unmatched ? <p role="note">{t('requesterUnmatched')}</p> : null}
      {view === undefined && hasArgumentsView(approval) ? (
        <p role="note">{t('viewUnreadable')}</p>
      ) : null}
      {view === undefined ? null : (
        <div className="nc-muted">
          {view.masked.length === 0 ? null : (
            <>
              <p>{t('viewMasked')}</p>
              <FieldList fields={view.masked} />
            </>
          )}
          {view.withheld.length === 0 ? null : (
            <>
              <p>
                {view.withheld.length === 1
                  ? t('viewWithheldOne')
                  : t('viewWithheld', { count: view.withheld.length })}
              </p>
              <FieldList fields={view.withheld} />
            </>
          )}
          {view.default === 'withhold' ? <p>{t('viewOthersWithheld')}</p> : null}
          {view.default === 'redact' ? <p>{t('viewOthersRedacted')}</p> : null}
          {view.appliedBy === 'opener' ? <p>{t('viewByOpener')}</p> : null}
        </div>
      )}
    </>
  );
}
