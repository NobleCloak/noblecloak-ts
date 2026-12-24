/**
 * Argument views (rev 22), with no state: what an approval shows of the arguments of its call. A view is applied here
 * and nowhere else; `app.ts` keeps the views an approval was opened under and calls in to answer a read.
 *
 * The mock has no RE2 engine. It takes a pattern that JavaScript compiles with the `u` flag and that uses neither a
 * lookaround nor a backreference, which refuses some patterns RE2 takes (inline flags, `(?P<name>)`).
 */
import { pathSegments, type Segment } from './rules.js';

export type ViewLevel = 'show' | 'mask' | 'withhold';
export type DefaultLevel = 'withhold' | 'redact' | 'show';
export type ArgumentMask =
  { readonly builtin: string } | { readonly pattern: string; readonly replace: string };

export interface ViewField {
  readonly path: string;
  readonly level: ViewLevel;
  readonly mask?: ArgumentMask;
  readonly description?: string;
}

/** `ToolInvocationConfig.approval_view`. */
export interface ApprovalView {
  readonly default?: DefaultLevel;
  readonly fields?: readonly ViewField[];
}

export interface WithheldField {
  readonly path: string;
  readonly description?: string;
}

export interface MaskedField extends WithheldField {
  readonly mask: string;
}

/** `Approval.arguments_view`. */
export interface ArgumentsView {
  readonly default: DefaultLevel;
  readonly withheld: readonly WithheldField[];
  readonly masked: readonly MaskedField[];
  readonly applied_by: 'deployment' | 'opener';
}

/** The built-in masks, as `Capabilities.argument_views.masks` lists them. */
export const BUILTIN_MASKS: readonly string[] = [
  'card_last4',
  'ssn_redact',
  'last4',
  'email_domain',
  'phone_last2',
  'redact',
  'pii_text',
];

export const REDACTED = '[redacted]';
const MAX_FIELDS = 64;
const MAX_PATH = 512;
const MAX_PATTERN = 256;
const MAX_DESCRIPTION = 200;
const DEFAULT_RANK: Readonly<Record<DefaultLevel, number>> = { withhold: 0, redact: 1, show: 2 };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- masks -------------------------------------------------------------------------------------

const digitsOf = (value: string): string => value.replace(/\D/g, '');

/** Whether a run of digits passes the Luhn check a card number passes. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const n = Number(digits[digits.length - 1 - i]) * (i % 2 === 1 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}

/**
 * A run of 13 or more digits. A card number by its length and check digit keeps its last four. A run that only holds
 * one is hidden whole: what stands beside it is often the security code or the expiry date. Any other number stays.
 */
function maskCardRun(run: string): string {
  const digits = digitsOf(run);
  if (digits.length <= 16 && luhn(digits)) return `•••• ${digits.slice(-4)}`;
  for (let from = 0; from + 13 <= digits.length; from += 1)
    for (let n = 13; n <= Math.min(19, digits.length - from); n += 1)
      if (luhn(digits.slice(from, from + n))) return '••••';
  return run;
}

const scrub = (text: string): string =>
  text
    .replace(/[^\s@,;<>()]+@([^\s@,;<>()]+\.[A-Za-z]{2,})/g, '•••@$1')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '•••-••-••••')
    .replace(/\d(?:[ -]?\d){12,}/g, maskCardRun)
    .replace(
      /(?:\+?\d{1,3}[ .-]?)?(?:\(\d{3}\)|\b\d{3})[ .-]?\d{3}[ .-]?\d{4}\b/g,
      (run) => `•••-•••-••${digitsOf(run).slice(-2)}`
    );

const template = (replace: string, groups: readonly (string | undefined)[]): string =>
  replace.replace(/\$([1-9])/g, (_, n: string) => groups[Number(n) - 1] ?? '');

/** The masked form of `value`. A mask that cannot be applied gives `[redacted]`, never the value. */
export function applyMask(mask: ArgumentMask, value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
    return REDACTED;
  const text = String(value);
  if ('pattern' in mask) {
    const matches = [...text.matchAll(new RegExp(mask.pattern, 'gu'))];
    if (matches.length === 0) return REDACTED;
    let out = '';
    let end = 0;
    for (const match of matches) {
      out += text.slice(end, match.index) + template(mask.replace, match.slice(1));
      end = match.index + match[0].length;
    }
    return out + text.slice(end);
  }
  const digits = digitsOf(text);
  switch (mask.builtin) {
    case 'card_last4':
      return digits.length > 4 ? `•••• ${digits.slice(-4)}` : REDACTED;
    case 'last4':
      return text.length > 4 ? `•••• ${text.slice(-4)}` : REDACTED;
    case 'ssn_redact':
      return typeof value === 'string' ? '•••-••-••••' : REDACTED;
    case 'email_domain': {
      const at = text.lastIndexOf('@');
      return typeof value === 'string' && at > 0 ? `•••${text.slice(at)}` : REDACTED;
    }
    case 'phone_last2':
      return typeof value === 'string' && digits.length > 2
        ? `•••-•••-••${digits.slice(-2)}`
        : REDACTED;
    case 'pii_text':
      return typeof value === 'string' ? scrub(text) : REDACTED;
    default:
      return REDACTED;
  }
}

// ---- paths -------------------------------------------------------------------------------------

/** Whether the segment `rule` of a view path covers the segment `at` of a value's path (or of another path). */
const segmentCovers = (rule: Segment, at: Segment): boolean => {
  if ('all' in rule) return 'all' in at || 'index' in at;
  if ('key' in rule) return 'key' in at && at.key === rule.key;
  return 'index' in at && at.index === rule.index;
};

/** Whether `rule` covers `at`: it is `at` or an ancestor of it. */
const covers = (rule: readonly Segment[], at: readonly Segment[]): boolean =>
  rule.length <= at.length &&
  rule.every((segment, i) => {
    const there = at[i];
    return there !== undefined && segmentCovers(segment, there);
  });

/** Whether `rule` names something strictly below `at`. */
const reachesBelow = (rule: readonly Segment[], at: readonly Segment[]): boolean =>
  rule.length > at.length &&
  at.every((segment, i) => {
    const named = rule[i];
    return named !== undefined && segmentCovers(named, segment);
  });

/** Whether the path syntax can write `segment`: an index, `[*]`, or a key of the characters `ArgumentPath` takes. */
const writable = (segment: Segment): boolean =>
  !('key' in segment) || /^[A-Za-z_][A-Za-z0-9_-]*$/.test(segment.key);

const writePath = (segments: readonly Segment[]): string | undefined => {
  if (segments.length === 0 || !segments.every(writable)) return undefined;
  return segments
    .map((s) => ('all' in s ? '[*]' : 'index' in s ? `[${String(s.index)}]` : `.${s.key}`))
    .join('');
};

/**
 * What is withheld for the secret at `at`: itself, or where a path cannot write it, the nearest enclosing value one
 * can. For a top-level member that is all the arguments, the empty path.
 */
const listable = (at: readonly Segment[]): readonly Segment[] => {
  const end = at.findIndex((segment) => !writable(segment));
  return end === -1 ? at : at.slice(0, end);
};

// ---- what a tool's input schema marks secret ---------------------------------------------------

/** Keywords whose subschema applies to keys or elements that no path names. */
const UNNAMED = [
  'additionalProperties',
  'unevaluatedProperties',
  'additionalItems',
  'unevaluatedItems',
  'contains',
] as const;
/** Keywords whose subschemas apply to the value itself. */
const BRANCHES = ['allOf', 'anyOf', 'oneOf', 'if', 'then', 'else', 'dependentSchemas'] as const;

/** Marked secret, or refers somewhere this walk does not follow, which counts as secret. */
const marked = (node: Record<string, unknown>): boolean =>
  node.writeOnly === true ||
  node.format === 'password' ||
  node.$dynamicRef !== undefined ||
  node.$recursiveRef !== undefined;

/** The schemas of the older `dependencies`, whose members are each a schema or a list of names. */
const dependencies = (node: Record<string, unknown>): unknown[] =>
  subschemas(node.dependencies, true).filter((value) => !Array.isArray(value));

/** The subschemas of a keyword that holds one, a list of them, or (`map`) one for each member. */
const subschemas = (value: unknown, map = false): unknown[] => {
  if (Array.isArray(value)) return value as unknown[];
  if (map) return isRecord(value) ? Object.values(value) : [];
  return value === undefined ? [] : [value];
};

/** What the local reference `ref` points at, or undefined for one that cannot be followed. */
function resolveRef(schema: unknown, ref: string): unknown {
  if (ref === '#') return schema;
  if (!ref.startsWith('#/')) return undefined;
  return ref
    .slice(2)
    .split('/')
    .map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>(
      (node, key) =>
        (isRecord(node) || Array.isArray(node)) && Object.hasOwn(node, key)
          ? (node as Record<string, unknown>)[key]
          : undefined,
      schema
    );
}

/** Whether anything under `node` is marked secret. A reference that cannot be followed counts as one. */
function holdsSecret(schema: unknown, node: unknown, refs: Set<string>): boolean {
  if (!isRecord(node)) return false;
  if (marked(node)) return true;
  const ref = node.$ref;
  if (typeof ref === 'string' && !refs.has(ref)) {
    refs.add(ref);
    const target = resolveRef(schema, ref);
    if (target === undefined || holdsSecret(schema, target, refs)) return true;
  }
  return [
    ...subschemas(node.properties, true),
    ...subschemas(node.patternProperties, true),
    ...subschemas(node.items),
    ...subschemas(node.prefixItems),
    ...subschemas(node.contentSchema),
    ...dependencies(node),
    ...UNNAMED.flatMap((keyword) => subschemas(node[keyword])),
    ...BRANCHES.flatMap((keyword) => subschemas(node[keyword], keyword === 'dependentSchemas')),
  ].some((child) => holdsSecret(schema, child, refs));
}

/**
 * The paths of the fields an input schema marks `writeOnly: true` or `format: password`. Where no path can name the
 * secret (it is under a keyword of `UNNAMED` or `patternProperties`, under a reference that cannot be followed, or
 * behind a recursion) the path of the enclosing value is given instead; an empty path is all the arguments.
 */
export function secretPaths(schema: unknown): Segment[][] {
  const out: Segment[][] = [];
  const seen = new Set<string>();
  const add = (at: Segment[]): void => {
    const key = JSON.stringify(at);
    if (!seen.has(key)) out.push(at);
    seen.add(key);
  };
  const walk = (node: unknown, at: Segment[], refs: ReadonlySet<string>): void => {
    if (!isRecord(node)) return;
    if (marked(node)) {
      add(at);
      return;
    }
    const ref = node.$ref;
    if (typeof ref === 'string') {
      const target = resolveRef(schema, ref);
      if (target === undefined) add(at);
      else if (!refs.has(ref)) walk(target, at, new Set([...refs, ref]));
      else if (holdsSecret(schema, target, new Set())) add(at);
    }
    const unnamed = [
      ...subschemas(node.patternProperties, true),
      ...subschemas(node.contentSchema),
      ...UNNAMED.flatMap((keyword) => subschemas(node[keyword])),
    ];
    if (unnamed.some((child) => holdsSecret(schema, child, new Set()))) add(at);
    if (isRecord(node.properties))
      for (const [key, child] of Object.entries(node.properties))
        walk(child, [...at, { key }], refs);
    // A list of schemas, `prefixItems` or the older `items`, gives one to each position.
    for (const list of [node.prefixItems, node.items])
      if (Array.isArray(list))
        for (const [index, child] of list.entries()) walk(child, [...at, { index }], refs);
    if (node.items !== undefined && !Array.isArray(node.items))
      walk(node.items, [...at, { all: true }], refs);
    for (const keyword of BRANCHES)
      for (const branch of subschemas(node[keyword], keyword === 'dependentSchemas'))
        walk(branch, at, refs);
    for (const branch of dependencies(node)) walk(branch, at, refs);
  };
  walk(schema, [], new Set());
  return out;
}

// ---- composition -------------------------------------------------------------------------------

/** What is shown of one value. A `mask` level always has its mask (see `levelOf`). */
type Effective =
  | { readonly level: 'show'; readonly description?: string }
  | { readonly level: 'withhold'; readonly description?: string }
  | { readonly level: 'mask'; readonly mask: ArgumentMask; readonly description?: string };

/** A field entry as an `Effective`; one that says `mask` and has none, which a write refuses, withholds. */
const levelOf = ({ level, mask, description }: ViewField): Effective => {
  const note = description === undefined ? {} : { description };
  if (level === 'show') return { level: 'show', ...note };
  if (level === 'withhold') return { level: 'withhold', ...note };
  return mask === undefined ? { level: 'withhold', ...note } : { level, mask, ...note };
};

interface Compiled {
  readonly fallback: DefaultLevel;
  readonly fields: readonly { at: readonly Segment[]; field: ViewField }[];
}

const compile = (view: ApprovalView): Compiled => ({
  fallback: view.default ?? 'withhold',
  fields: (view.fields ?? []).flatMap((field) => {
    const at = pathSegments(field.path);
    return at === undefined ? [] : [{ at, field }];
  }),
});

const sameMask = (a: ArgumentMask, b: ArgumentMask): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The tighter of two: `withhold`, then `mask`, then `show`; two different masks withhold. */
function tighter(a: Effective, b: Effective): Effective {
  const description = a.description ?? b.description;
  const note = description === undefined ? {} : { description };
  if (a.level === 'withhold' || b.level === 'withhold') return { level: 'withhold', ...note };
  if (a.level === 'show') return b;
  if (b.level === 'show') return a;
  return sameMask(a.mask, b.mask)
    ? { level: 'mask', mask: a.mask, ...note }
    : { level: 'withhold', ...note };
}

/**
 * What one view says of the value at `at`: its longest covering field, else its default. A `redact` default masks a
 * top-level member and withholds anything below, since a nested name can itself be data.
 */
function levelIn(view: Compiled, at: readonly Segment[]): Effective {
  const covering = view.fields.filter((f) => covers(f.at, at));
  const longest = Math.max(0, ...covering.map((f) => f.at.length));
  const decisive = covering
    .filter((f) => f.at.length === longest)
    .map(({ field }) => levelOf(field));
  if (decisive.length > 0) return decisive.reduce(tighter);
  if (view.fallback === 'show') return { level: 'show' };
  if (view.fallback === 'redact' && at.length === 1)
    return { level: 'mask', mask: { builtin: 'redact' } };
  return { level: 'withhold' };
}

const effective = (views: readonly Compiled[], at: readonly Segment[]): Effective =>
  views.map((view) => levelIn(view, at)).reduce(tighter, { level: 'show' });

const tightestDefault = (views: readonly ApprovalView[]): DefaultLevel =>
  views
    .map((v) => v.default ?? 'withhold')
    .reduce<DefaultLevel>((a, b) => (DEFAULT_RANK[b] < DEFAULT_RANK[a] ? b : a), 'show');

/** Whether `value` is of the kind `segment` goes through. `null` holds nothing, so no path can miss in it. */
const takes = (value: unknown, segment: Segment): boolean =>
  value === null || ('key' in segment ? isRecord(value) : Array.isArray(value));

/**
 * The arguments as `views` composed show them, with what they hid. `secrets` (see `secretPaths`) are withheld
 * whatever a view says. A value a hiding path cannot go through is hidden whole. The paths of `withheld` and
 * `masked` come from the views and the schema, never from `args`.
 */
export function applyViews(
  views: readonly ApprovalView[],
  secrets: readonly (readonly Segment[])[],
  args: Readonly<Record<string, unknown>>
): { arguments: Record<string, unknown>; arguments_view: ArgumentsView } {
  const compiled = views.map(compile);
  const hiddenSecrets = secrets.map(listable);
  if (hiddenSecrets.length > 0)
    compiled.push({
      fallback: 'show',
      fields: hiddenSecrets.map((at) => ({ at, field: { path: '', level: 'withhold' } })),
    });
  // `withheld` lists no path for all the arguments, so the default is what tells a reader of it.
  const fallback = hiddenSecrets.some((at) => at.length === 0)
    ? 'withhold'
    : tightestDefault(views);
  const named = compiled.flatMap((v) => v.fields.map((f) => f.at));
  const hiding = compiled.flatMap((v) =>
    v.fields.filter((f) => f.field.level !== 'show').map((f) => f.at)
  );
  const hidden = Symbol('hidden');
  const nothing = (at: readonly Segment[]): unknown =>
    fallback === 'redact' && at.length === 1 ? REDACTED : hidden;
  const walk = (value: unknown, at: readonly Segment[]): unknown => {
    const astray = hiding.some((rule) => {
      const next = rule[at.length];
      return next !== undefined && reachesBelow(rule, at) && !takes(value, next);
    });
    if (astray) return nothing(at);
    const here = effective(compiled, at);
    const below = named.some((rule) => reachesBelow(rule, at));
    if (below && (Array.isArray(value) || isRecord(value))) {
      const out = Array.isArray(value)
        ? value.map((item, index) => walk(item, [...at, { index }])).filter((v) => v !== hidden)
        : Object.fromEntries(
            Object.entries(value)
              .map(([key, item]) => [key, walk(item, [...at, { key }])] as const)
              .filter(([, v]) => v !== hidden)
          );
      if (here.level === 'show' || Object.keys(out).length > 0) return out;
      return nothing(at);
    }
    if (here.level === 'show') return value;
    if (here.level === 'mask') return applyMask(here.mask, value);
    return hidden;
  };
  const shown = Object.fromEntries(
    Object.entries(args)
      .map(([key, value]) => [key, walk(value, [{ key }])] as const)
      .filter(([, v]) => v !== hidden)
  );
  const withheld: WithheldField[] = [];
  const masked: MaskedField[] = [];
  const listed = new Set<string>();
  for (const at of named) {
    const path = writePath(at);
    if (path === undefined || listed.has(path)) continue;
    listed.add(path);
    const here = effective(compiled, at);
    const note = here.description === undefined ? {} : { description: here.description };
    if (here.level === 'withhold') withheld.push({ path, ...note });
    if (here.level === 'mask') {
      const { mask } = here;
      masked.push({ path, mask: 'builtin' in mask ? mask.builtin : 'pattern', ...note });
    }
  }
  return {
    arguments: shown,
    arguments_view: { default: fallback, withheld, masked, applied_by: 'deployment' },
  };
}

/**
 * Whether `proposed` lets an approver see a value, whole or masked, that the composition of `today` hides. It
 * compares each path either names, and a field neither names.
 */
export function showsMore(proposed: ApprovalView, today: readonly ApprovalView[]): boolean {
  const after = compile(proposed);
  const before = today.map(compile);
  const unnamed: Segment[] = [{ key: '' }];
  const places = [unnamed, ...[after, ...before].flatMap((v) => v.fields.map((f) => [...f.at]))];
  return places.some((at) => {
    const next = levelIn(after, at);
    const now = effective(before, at);
    const nothing = (e: Effective): boolean =>
      e.level === 'withhold' || (e.level === 'mask' && sameMask(e.mask, { builtin: 'redact' }));
    if (nothing(next) || now.level === 'show') return false;
    if (next.level !== 'mask' || now.level !== 'mask' || nothing(now)) return true;
    return !sameMask(next.mask, now.mask);
  });
}

/**
 * Whether two JSON values are equal, whatever the order of object members. Unlike `jcs` it takes every value a
 * request body can hold, such as the integers and strings a canonical form refuses.
 */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
    );
  }
  return a === b;
}

/**
 * What two opener views of one call both show: a member either one lacks is dropped, and a value they give
 * differently is `[redacted]`.
 */
export function intersectShown(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const both = (x: unknown, y: unknown): unknown => {
    if (isRecord(x) && isRecord(y)) return intersectShown(x, y);
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length)
      return x.map((item, i) => both(item, y[i]));
    return x === y ? x : REDACTED;
  };
  return Object.fromEntries(
    Object.keys(a)
      .filter((key) => Object.hasOwn(b, key))
      .map((key) => [key, both(a[key], b[key])])
  );
}

// ---- refusals at write -------------------------------------------------------------------------

/** Why a pattern is refused, or the number of its groups. */
function groupsOf(pattern: string): number | undefined {
  // A lookaround or a backreference is no RE2. Escaped backslashes are removed first, so `\\1` is not one.
  if (/\(\?<?[=!]|\\[1-9]|\\k/.test(pattern.replace(/\\\\/g, ''))) return undefined;
  try {
    new RegExp(pattern, 'u');
    return (new RegExp(`${pattern}|`, 'u').exec('')?.length ?? 1) - 1;
  } catch {
    return undefined;
  }
}

export interface ViewProblem {
  /** A path within the view, such as `fields[2].mask.pattern`. */
  readonly member: string;
  readonly why: string;
}

/**
 * Why a write of `view` against a tool with `inputSchema` is refused, or undefined. A value of the wrong JSON type
 * is left to schema validation.
 */
export function viewProblem(view: unknown, inputSchema: unknown): ViewProblem | undefined {
  if (!isRecord(view) || !Array.isArray(view.fields)) return undefined;
  const fields: unknown[] = view.fields;
  if (fields.length > MAX_FIELDS)
    return { member: 'fields', why: `at most ${String(MAX_FIELDS)} fields are accepted.` };
  const secrets = secretPaths(inputSchema);
  const paths = new Set<string>();
  for (const [i, field] of fields.entries()) {
    if (!isRecord(field)) continue;
    const at = `fields[${String(i)}]`;
    const path = String(field.path);
    const segments = path.length > MAX_PATH ? undefined : pathSegments(path);
    if (segments === undefined) return { member: `${at}.path`, why: `${path} is not a path.` };
    if (paths.has(path)) return { member: `${at}.path`, why: `${path} is named twice.` };
    paths.add(path);
    if ((field.level === 'mask') !== (field.mask !== undefined))
      return { member: `${at}.mask`, why: 'mask is required with level mask and only there.' };
    if (typeof field.description === 'string' && field.description.length > MAX_DESCRIPTION)
      return {
        member: `${at}.description`,
        why: `at most ${String(MAX_DESCRIPTION)} characters are accepted.`,
      };
    // Refused when the field is a secret path or lies below one. A parent of a secret may be shown: `applyViews`
    // still withholds the secret part.
    if (field.level !== 'withhold' && secrets.some((secret) => covers(secret, segments)))
      return {
        member: `${at}.level`,
        why: `${path} is marked secret by the tool's input schema and can only be withheld.`,
      };
    const mask = field.mask;
    if (!isRecord(mask)) continue;
    if (typeof mask.builtin === 'string' && !BUILTIN_MASKS.includes(mask.builtin))
      return { member: `${at}.mask.builtin`, why: `there is no built-in mask ${mask.builtin}.` };
    if (typeof mask.pattern !== 'string') continue;
    const groups = mask.pattern.length > MAX_PATTERN ? undefined : groupsOf(mask.pattern);
    if (groups === undefined)
      return {
        member: `${at}.mask.pattern`,
        why: `the pattern is not an RE2 expression of at most ${String(MAX_PATTERN)} characters.`,
      };
    const named = [...String(mask.replace).matchAll(/\$([1-9])/g)].map((m) => Number(m[1]));
    if (named.some((n) => n > groups))
      return { member: `${at}.mask.replace`, why: 'it names a group the pattern does not have.' };
  }
  return undefined;
}
