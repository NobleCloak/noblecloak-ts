/**
 * What a pending card says beside its call (contract rev 22): that the requester could not be matched to a member,
 * that a proposed view shows approvers more, and what the view of this call masked and withheld. The service applies
 * the view before it answers; nothing here filters. All raw text, which a renderer escapes and cuts.
 */
import { CARD_TEXT, fill } from './text.js';

/** At most this many fields are named on one line, and this many proposed views get a line; the rest are counted. */
export const MAX_NOTE_ENTRIES = 10;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const recordsOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? (value as unknown[]).filter(isRecord) : [];

function fieldList(fields: readonly Record<string, unknown>[]): string {
  const named = fields.slice(0, MAX_NOTE_ENTRIES).map((field) => {
    const path = String(field.path);
    return typeof field.description === 'string'
      ? fill(CARD_TEXT.viewFieldNote, { path, description: field.description })
      : path;
  });
  const rest = fields.length - named.length;
  if (rest > 0) named.push(fill(CARD_TEXT.viewFieldsMore, { count: String(rest) }));
  return named.join(CARD_TEXT.viewFieldJoin);
}

/** A list of fields, each with its `path`, or undefined for anything else. */
function fieldsOf(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const fields = recordsOf(value).filter((field) => typeof field.path === 'string');
  return fields.length === value.length ? fields : undefined;
}

/**
 * The lines about `approval.arguments_view`, for a card that shows the call it was applied to. One that is there and
 * cannot be read says so, so that hidden values are not taken for the call itself.
 */
function viewLines(view: unknown): string[] {
  if (view === undefined || view === null) return [];
  if (!isRecord(view)) return [CARD_TEXT.viewUnreadable];
  const masked = fieldsOf(view.masked);
  const withheld = fieldsOf(view.withheld);
  if (
    masked === undefined ||
    withheld === undefined ||
    typeof view.default !== 'string' ||
    typeof view.applied_by !== 'string'
  )
    return [CARD_TEXT.viewUnreadable];
  const out: string[] = [];
  if (masked.length > 0) out.push(fill(CARD_TEXT.viewMasked, { fields: fieldList(masked) }));
  if (withheld.length > 0)
    out.push(
      fill(withheld.length === 1 ? CARD_TEXT.viewWithheldOne : CARD_TEXT.viewWithheld, {
        count: String(withheld.length),
        fields: fieldList(withheld),
      })
    );
  if (view.default === 'withhold') out.push(CARD_TEXT.viewOthersWithheld);
  if (view.default === 'redact') out.push(CARD_TEXT.viewOthersRedacted);
  if (view.applied_by === 'opener') out.push(CARD_TEXT.viewByOpener);
  return out;
}

/** The lines of a pending card. `showsCall` is whether the card carries the arguments. */
export function cardNotes(
  approval: Readonly<Record<string, unknown>>,
  showsCall: boolean
): string[] {
  const out: string[] = [];
  if (approval.requester_match === 'none') out.push(CARD_TEXT.requesterUnmatched);
  const preview = isRecord(approval.preview) ? approval.preview : undefined;
  const more = recordsOf(preview?.views).filter((entry) => entry.shows_more === true);
  for (const entry of more.slice(0, MAX_NOTE_ENTRIES))
    out.push(
      fill(CARD_TEXT.viewShowsMore, {
        tool: typeof entry.tool_ref === 'string' ? entry.tool_ref : '',
      })
    );
  if (more.length > MAX_NOTE_ENTRIES)
    out.push(fill(CARD_TEXT.viewFieldsMore, { count: String(more.length - MAX_NOTE_ENTRIES) }));
  if (showsCall) out.push(...viewLines(approval.arguments_view));
  return out;
}
