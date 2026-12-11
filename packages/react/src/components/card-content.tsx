import { useEffect, useRef } from 'react';

import type { JsonObject } from '../approvals-types.js';
import { CallView, callIsWhole, digestOnlyLabel, formatCall } from './call-view.js';
import type { CallViewProps } from './call-view.js';
import { clipText } from './format.js';
import type { FormattedJson } from './format-json.js';
import type { ApprovalsLabelKey, Translate } from './labels.js';
import { Safe } from './safe.js';
import { useNc } from './slots.js';

/** A string field longer than this, or a nested value whose compact JSON is, is cut on the card. */
export const FIELD_CLIP = 280;
/** A call with more fields than this shows only the first ones on the card. */
export const FIELD_MAX = 8;

const fits = (value: unknown): boolean => {
  if (typeof value === 'string') return value.length <= FIELD_CLIP;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return true;
  return JSON.stringify(value).length <= FIELD_CLIP;
};

/**
 * Whether the card's fields show the whole call: at most `FIELD_MAX` fields, each a string of at most `FIELD_CLIP`
 * characters, a number, a boolean, null, or a nested value whose compact JSON is at most `FIELD_CLIP` characters,
 * and no number a double may not hold as sent (the field shows the parsed number). No arguments is whole: there is
 * nothing to show.
 */
export function cardIsWhole(args: JsonObject | undefined, t: Translate): boolean {
  if (args === undefined) return true;
  const values = Object.values(args);
  if (values.length > FIELD_MAX || !values.every(fits)) return false;
  return callIsWhole(formatCall(args, true, t));
}

/** What a card shows of its call, and whether that is the whole call. */
export interface CardView {
  /** The fields show the whole call, and the call holds no repeated key or inexact number. */
  readonly fieldsWhole: boolean;
  /** `formatCall` of the arguments while the full call is shown; `undefined` otherwise. */
  readonly shown: FormattedJson | undefined;
  /** Everything the call holds is on screen: the fields, or the full call. Approve needs it. */
  readonly whole: boolean;
}

/**
 * The one place a card decides what it shows and whether that is the whole call, so the content it renders and the
 * Approve it enables read the same result. `source` is the call's text as sent: a key it names twice is not in the
 * parsed fields, so a call with one is never whole as fields and is read through the full call, which says so.
 */
export function cardView(
  args: JsonObject | undefined,
  source: string | undefined,
  expanded: boolean,
  showAll: boolean,
  t: Translate
): CardView {
  if (args === undefined) return { fieldsWhole: true, shown: undefined, whole: true };
  const fieldsWhole = cardIsWhole(args, t) && callIsWhole(formatCall(args, true, t, source));
  if (!expanded) return { fieldsWhole, shown: undefined, whole: fieldsWhole };
  const shown = formatCall(args, showAll, t, source);
  return { fieldsWhole, shown, whole: callIsWhole(shown) };
}

/** What a key segment may be made of to be put in words; any other key is shown as written. */
const WORDABLE = /^[A-Za-z0-9_.-]+$/;
const keyWords = (key: string): string => {
  if (!WORDABLE.test(key)) return key;
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words === '' ? key : words;
};

/**
 * The label of each key: in words, as a tool is (`account_id` reads `account id`), unless two keys would then read
 * alike (`amount` and `amount_`): then every key is shown as written, so no two fields can pass for one another.
 */
function keyLabels(keys: readonly string[]): readonly string[] {
  const labels = keys.map(keyWords);
  return new Set(labels).size === labels.length ? labels : keys;
}

/** A field's value as text: a string as it is, anything else as its compact JSON (`-0` kept). */
function valueText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  return JSON.stringify(value);
}

function FieldValue({ value, clip }: { readonly value: unknown; readonly clip: boolean }) {
  const text = valueText(value);
  const shown = clip ? clipText(text, FIELD_CLIP) : text;
  // A string reads as text; anything else (a number, `true`, `null`, an object) and an empty string as code, so the
  // string "true" and the boolean true are told apart.
  return typeof value === 'string' && value !== '' ? (
    <Safe>{shown}</Safe>
  ) : (
    <code>
      <Safe>{typeof value === 'string' ? '""' : shown}</Safe>
    </code>
  );
}

export interface CardContentProps {
  readonly args: JsonObject | undefined;
  /** The text of the response's `arguments` member, when the read kept it. */
  readonly argumentsSource?: string | undefined;
  /** The service's reason the arguments are not shown (`Approval.arguments_state`). */
  readonly argumentsState?: string | undefined;
  readonly phase: CallViewProps['phase'];
  readonly t: Translate;
  /** The full call is shown in place of the fields. */
  readonly expanded: boolean;
  readonly onExpand: () => void;
  /** The full call's own "Show all", past its first 4000 characters. */
  readonly showAll: boolean;
  readonly onShowAll: () => void;
  /** The label of the button that shows the full call. Default `cardReadFullToApprove`. */
  readonly expandLabel?: ApprovalsLabelKey;
}

/**
 * A card's call: the fields as label/value rows (keys in words, every key and value escaped and isolated, values as
 * text), or, when the arguments are not shown, the sentence that says why and no empty box. When the fields are not
 * the whole call they are cut, the rest counted, and a button shows the full call (`CallView`) in their place.
 */
export function CardContent({
  args,
  argumentsSource,
  argumentsState,
  phase,
  t,
  expanded,
  onExpand,
  showAll,
  onShowAll,
  expandLabel = 'cardReadFullToApprove',
}: CardContentProps) {
  const { Button } = useNc();
  // Pressing the button removes it: the full call takes focus, so focus does not drop to the page.
  const fullRef = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (expanded && pressed.current) {
      pressed.current = false;
      fullRef.current?.focus();
    }
  }, [expanded]);

  if (args === undefined) {
    return <p className="nc-card-why">{t(digestOnlyLabel(phase, argumentsState))}</p>;
  }
  const view = cardView(args, argumentsSource, expanded, showAll, t);
  if (expanded) {
    return (
      <div ref={fullRef} tabIndex={-1} className="nc-card-full">
        <CallView
          arguments={args}
          shown={view.shown}
          showAll={showAll}
          onShowAll={onShowAll}
          // Never shown here: the call view shows the digest only when there are no arguments.
          digest=""
          phase={phase}
          t={t}
          onCopyResult={() => undefined}
        />
      </div>
    );
  }
  const entries = Object.entries(args);
  if (entries.length === 0) return <p className="nc-card-why">{t('cardNoArguments')}</p>;
  const clip = !view.fieldsWhole;
  const listed = clip ? entries.slice(0, FIELD_MAX) : entries;
  const labels = keyLabels(entries.map(([key]) => key));
  const more = entries.length - listed.length;
  return (
    <>
      <dl className="nc-card-fields">
        {listed.map(([key, value], index) => (
          <div key={key}>
            <dt>
              <Safe>{labels[index]}</Safe>
            </dt>
            <dd>
              <FieldValue value={value} clip={clip} />
            </dd>
          </div>
        ))}
      </dl>
      {more > 0 ? <p className="nc-muted">{t('cardMoreFields', { count: more })}</p> : null}
      {clip ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            pressed.current = true;
            onExpand();
          }}
        >
          {t(expandLabel)}
        </Button>
      ) : null}
    </>
  );
}
