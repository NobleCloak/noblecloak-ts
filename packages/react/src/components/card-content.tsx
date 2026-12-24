import { useEffect, useRef } from 'react';

import type { JsonObject } from '../approvals-types.js';
import { CallView, callIsWhole, digestOnlyLabel, formatCall } from './call-view.js';
import type { CallViewProps } from './call-view.js';
import { clipText } from './format.js';
import { escapeInvisible } from './format-json.js';
import type { FormattedJson } from './format-json.js';
import type { ApprovalsLabelKey, Translate } from './labels.js';
import { Safe } from './safe.js';
import { useNc } from './slots.js';

/** A string field longer than this, or a nested value whose compact JSON is, is cut on the card. */
export const FIELD_CLIP = 280;
/** A call with more fields than this shows only the first ones on the card. */
export const FIELD_MAX = 8;

/**
 * A string that is empty, all blank, or starts or ends with a blank reads as blank or ambiguous as a field (the field
 * shows text unquoted): it is read through the full call, which shows strings quoted.
 */
const readsPlain = (value: string): boolean => value !== '' && value.trim() === value;

const fits = (value: unknown): boolean => {
  if (typeof value === 'string') return value.length <= FIELD_CLIP && readsPlain(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return true;
  return JSON.stringify(value).length <= FIELD_CLIP;
};

/**
 * Whether the card's fields show the whole call: at most `FIELD_MAX` fields, each a string of at most `FIELD_CLIP`
 * characters that is not empty and neither starts nor ends with a blank, a number, a boolean, null, or a nested value
 * whose compact JSON is at most `FIELD_CLIP` characters,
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
 * Whether every number in `source` (the call's text as sent), at any depth, reads exactly as the parsed number the
 * card shows (`String(n)`): `1.9999999999999999999` parses to 2, `1.0` to 1, `1e2` to 100, so none of them is. Where
 * the runtime cannot give a reviver the sent text, a number that is not an integer is not trusted. Text that is not
 * JSON is not exact.
 */
export function numbersExact(source: string): boolean {
  let exact = true;
  try {
    JSON.parse(source, (_key: string, value: unknown, context?: { source?: string }) => {
      if (typeof value === 'number') {
        const sent = context?.source;
        if (sent === undefined ? !Number.isInteger(value) : sent !== String(value)) exact = false;
      }
      return value;
    });
  } catch {
    return false;
  }
  return exact;
}

/**
 * The one place a card decides what it shows and whether that is the whole call, so the content it renders and the
 * Approve it enables read the same result. `source` is the call's text as sent: a key it names twice is not in the
 * parsed fields, and a number sent with more than a double holds is shown parsed, so a call with either is never
 * whole as fields and is read through the full call, which shows the text as sent.
 */
export function cardView(
  args: JsonObject | undefined,
  source: string | undefined,
  expanded: boolean,
  showAll: boolean,
  t: Translate
): CardView {
  if (args === undefined) return { fieldsWhole: true, shown: undefined, whole: true };
  const fieldsWhole =
    cardIsWhole(args, t) &&
    callIsWhole(formatCall(args, true, t, source)) &&
    (source === undefined || numbersExact(source));
  if (!expanded) return { fieldsWhole, shown: undefined, whole: fieldsWhole };
  const shown = formatCall(args, showAll, t, source);
  return { fieldsWhole, shown, whole: callIsWhole(shown) };
}

/** A key shown bare: a plain identifier, which cannot read as the quoted form of another key. */
const PLAIN_KEY = /^[A-Za-z0-9_.-]+$/;

/**
 * A key as its label, never put in words (the label must name the field the tool reads). A plain identifier
 * (`[A-Za-z0-9_.-]+`) is shown bare; every other key (empty, or holding a blank, a quote, a backslash, a colon, any
 * non-ASCII or invisible character) is shown JSON-quoted with escapes, as the full call shows keys. So `amount` and
 * `amount `, or a literal key spelling the escaped form of `a` + U+200B and the key `a` + U+200B itself, cannot pass
 * for one another.
 */
export function keyLabel(key: string): string {
  return PLAIN_KEY.test(key) ? key : escapeInvisible(JSON.stringify(key));
}

/** Why the card shows no arguments: the reason `digestOnlyLabel` chose, in words that name no digest (the card has none). */
const CARD_WHY: Readonly<Record<string, ApprovalsLabelKey>> = {
  callDigestOnlyLoaded: 'cardDigestOnlyOpen',
  callDigestOnlyResolved: 'cardDigestOnlyFinal',
  callNoArgumentsReturned: 'cardNoArgumentsReturned',
  callNotEnabled: 'cardNotEnabled',
  callNotSent: 'cardNotSent',
  callWithheld: 'cardWithheld',
};

export function cardWhyLabel(
  phase: CallViewProps['phase'],
  argumentsState: string | undefined
): ApprovalsLabelKey {
  const key = digestOnlyLabel(phase, argumentsState);
  return (Object.hasOwn(CARD_WHY, key) ? CARD_WHY[key] : undefined) ?? 'cardDigestOnlyOpen';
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
  /** A view was applied to `args`: an empty object is then a call whose fields are all hidden. */
  readonly viewed?: boolean;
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
 * A card's call: the fields as label/value rows (keys as written, every key and value escaped and isolated, values as
 * text), or, when the arguments are not shown, the sentence that says why and no empty box. When the fields are not
 * the whole call they are cut, the rest counted, and a button shows the full call (`CallView`) in their place.
 */
export function CardContent({
  args,
  argumentsSource,
  argumentsState,
  viewed = false,
  phase,
  t,
  expanded,
  onExpand,
  showAll,
  onShowAll,
  expandLabel = 'cardReadFullToApprove',
}: CardContentProps) {
  const { Button } = useNc();
  // Pressing the button removes it: the full call takes focus, so focus does not drop to the page. It is focused
  // without scrolling: Chromium scrolls a focused element taller than the view to its top edge even when its start is
  // already on screen, which pushes the card's sentence off the top. Only a call whose start is out of view is
  // scrolled, to bring that start in.
  const fullRef = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    const full = fullRef.current;
    if (!expanded || !pressed.current || full === null) return;
    pressed.current = false;
    full.focus({ preventScroll: true });
    const top = full.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight) full.scrollIntoView({ block: 'start' });
  }, [expanded]);

  if (args === undefined) {
    return <p className="nc-card-why">{t(cardWhyLabel(phase, argumentsState))}</p>;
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
          viewed={viewed}
          t={t}
          onCopyResult={() => undefined}
        />
      </div>
    );
  }
  const entries = Object.entries(args);
  if (entries.length === 0)
    return viewed ? null : <p className="nc-card-why">{t('cardNoArguments')}</p>;
  const clip = !view.fieldsWhole;
  const listed = clip ? entries.slice(0, FIELD_MAX) : entries;
  const more = entries.length - listed.length;
  return (
    <>
      <dl className="nc-card-fields">
        {listed.map(([key, value]) => (
          <div key={key}>
            <dt>
              <Safe>{keyLabel(key)}</Safe>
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
