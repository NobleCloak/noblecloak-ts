/**
 * How `@noblecloak/react` 0.14.0, the release for contract rev 22, reads a page of policies: `policyOf` and `pageOf` of
 * its `permissions-parse.ts`, copied, with the members a test does not look at left out of what they return. Every check
 * that makes a page unreadable is here. It is frozen: it stands for clients already installed, so a change to the
 * contract that it cannot read is one that breaks them. Do not update it to make a test pass.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const REV22_KINDS = ['tool_invocation', 'spending', 'duplicate_requests', 'approval_routing'];

export interface Rev22Policy {
  readonly id: string;
  readonly kind: string;
  readonly kindKnown: boolean;
}

function subjectOf(value: unknown): object | undefined {
  if (!isRecord(value) || !isText(value.type)) return undefined;
  if (value.id === undefined) return { type: value.type };
  return isText(value.id) ? { type: value.type, id: value.id } : undefined;
}

function targetsOf(value: unknown): 'all' | readonly string[] | undefined | null {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;
  if (value.tools === 'all') return 'all';
  if (Array.isArray(value.tools) && value.tools.length > 0 && value.tools.every(isText))
    return [...value.tools];
  return null;
}

function policyOf(value: unknown): Rev22Policy | undefined {
  if (!isRecord(value)) return undefined;
  const { id, version, source, kind, subjects, config } = value;
  if (!isText(id) || !isCount(version) || !isText(source) || !isText(kind)) return undefined;
  if (!Array.isArray(subjects) || !isRecord(config)) return undefined;
  if (subjects.map(subjectOf).some((s) => s === undefined)) return undefined;
  if (targetsOf(value.targets) === null) return undefined;
  return { id, kind, kindKnown: REV22_KINDS.includes(kind) };
}

/** The policies of a list envelope, or `undefined` for a page it reads as unreadable (one bad row is enough). */
export function rev22PolicyPage(value: unknown): readonly Rev22Policy[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.data)) return undefined;
  const rows: Rev22Policy[] = [];
  for (const item of value.data as unknown[]) {
    const parsed = policyOf(item);
    if (parsed === undefined) return undefined;
    rows.push(parsed);
  }
  if (!isRecord(value.meta)) return undefined;
  const next = value.meta.next;
  return next === null || next === undefined || isText(next) ? rows : undefined;
}
