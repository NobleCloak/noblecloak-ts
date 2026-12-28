/**
 * What a card says beside its call (contract rev 22): on a pending one, the spending limits the call is over (rev 23),
 * that the requester could not be matched to a member, which policies of a proposal loosen something or have no effect,
 * and that a proposed view shows approvers more; on any that shows the call, what the view of it masked and withheld. And, for a message that does not show the
 * whole call of a proposal though the organisation allows it in chat, what it proposes. The service applies the view
 * before it answers; nothing here filters. All raw text, which a renderer escapes and cuts.
 */
import { overLimitLines } from './over-limits.js';
import { CARD_TEXT, fill } from './text.js';

/**
 * At most this many fields are named on one line, and this many proposed policies, proposed views, policies that
 * loosen and policies with no effect each get a line; the rest are counted.
 */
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

/** What a view says of fields it does not name, and who applied it. Any other value may hide something this version cannot tell. */
const VIEW_DEFAULTS: readonly unknown[] = ['show', 'withhold', 'redact'];
const VIEW_APPLIERS: readonly unknown[] = ['deployment', 'opener'];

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
    !VIEW_DEFAULTS.includes(view.default) ||
    !VIEW_APPLIERS.includes(view.applied_by)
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

/** At most this many characters of an id are in a line, so that no id takes the room of what stands after it. */
const MAX_ID_CHARS = 80;

/** An id in quotes, cut, with a quote inside it escaped: its text cannot pass for the words of the line. */
const quoted = (id: string): string => {
  const chars = Array.from(id);
  return JSON.stringify(
    chars.length > MAX_ID_CHARS ? chars.slice(0, MAX_ID_CHARS).join('') + CARD_TEXT.more : id
  );
};

/** The words for a mode; one this version does not know reads as sent. */
const MODE_TEXT: Readonly<Record<string, string>> = {
  always_allow: CARD_TEXT.modeAlwaysAllow,
  ask: CARD_TEXT.modeAsk,
  escalate: CARD_TEXT.modeEscalate,
  deny: CARD_TEXT.modeDeny,
};
const modeText = (mode: string): string =>
  Object.hasOwn(MODE_TEXT, mode) ? (MODE_TEXT[mode] ?? mode) : quoted(mode).slice(1, -1);

/** From the loosest to the tightest. A mode this version does not know comes after `always_allow`, before the rest. */
const looseness = (mode: unknown): number => {
  const rank = ['always_allow', undefined, 'ask', 'escalate', 'deny'].indexOf(mode as string);
  return rank === -1 ? 1 : rank;
};

/** The entries with the loosest mode first, otherwise in their order, so that the ones a cap leaves out are the tightest. */
const loosestFirst = (entries: unknown, modeFrom: (entry: unknown) => unknown): unknown[] =>
  [...(entries as unknown[])].sort((a, b) => looseness(modeFrom(a)) - looseness(modeFrom(b)));

/** Who a line of the preview is for: a `PolicySubject`, or undefined when it is not one. */
function subjectText(subject: unknown): string | undefined {
  if (!isRecord(subject) || typeof subject.type !== 'string') return undefined;
  if (subject.type === 'organization') return CARD_TEXT.subjectOrganization;
  const { type, id } = subject;
  if (typeof id !== 'string') return undefined;
  if (type === 'role')
    return id === 'everyone'
      ? CARD_TEXT.subjectEveryone
      : fill(CARD_TEXT.subjectRole, { id: quoted(id) });
  if (type === 'service') return fill(CARD_TEXT.subjectService, { id: quoted(id) });
  return fill(CARD_TEXT.subjectOther, { type: quoted(type).slice(1, -1), id: quoted(id) });
}

/** A `loosening` entry as a line; one without a subject is a baseline's, for everyone. */
function looseningLine(entry: unknown): string | undefined {
  if (!isRecord(entry)) return undefined;
  const { tool_ref: tool, from, to } = entry;
  const subject =
    entry.subject === undefined ? CARD_TEXT.subjectEveryone : subjectText(entry.subject);
  if (typeof tool !== 'string' || typeof from !== 'string' || typeof to !== 'string')
    return undefined;
  return subject === undefined
    ? undefined
    : fill(CARD_TEXT.policyLoosens, {
        subject,
        from: modeText(from),
        to: modeText(to),
        tool: quoted(tool),
      });
}

/** An `ineffective` entry as a line. */
function ineffectiveLine(entry: unknown): string | undefined {
  if (!isRecord(entry) || typeof entry.tool_ref !== 'string') return undefined;
  const subject = subjectText(entry.subject);
  return subject === undefined
    ? undefined
    : fill(CARD_TEXT.policyIneffective, { subject, tool: quoted(entry.tool_ref) });
}

/** At most `MAX_NOTE_ENTRIES` of `lines`, and how many more there are. */
const capped = (lines: readonly string[]): string[] =>
  lines.length <= MAX_NOTE_ENTRIES
    ? [...lines]
    : [
        ...lines.slice(0, MAX_NOTE_ENTRIES),
        fill(CARD_TEXT.viewFieldsMore, { count: String(lines.length - MAX_NOTE_ENTRIES) }),
      ];

/**
 * What a proposal's preview says its policies change: each one that loosens, the loosest first, then each that has no effect. An entry
 * that cannot be read, a list that is none, or a preview that is no object or has no `loosening` (which the contract
 * requires), says so, so that a loosening is not left out unseen. `ineffective` is optional.
 */
function policyChangeLines(preview: unknown): string[] {
  if (preview === undefined || preview === null) return [];
  const read = (
    value: unknown,
    line: (entry: unknown) => string | undefined
  ): (string | undefined)[] =>
    Array.isArray(value) ? (value as unknown[]).map(line) : [undefined];
  const readable = (line: string | undefined): line is string => line !== undefined;
  const lists = isRecord(preview) ? preview : {};
  const loosens = read(
    Array.isArray(lists.loosening)
      ? loosestFirst(lists.loosening, (entry) => (isRecord(entry) ? entry.to : undefined))
      : lists.loosening,
    looseningLine
  );
  const ineffective =
    lists.ineffective === undefined ? [] : read(lists.ineffective, ineffectiveLine);
  return [
    ...capped(loosens.filter(readable)),
    ...capped(ineffective.filter(readable)),
    ...([...loosens, ...ineffective].every(readable) ? [] : [CARD_TEXT.policyChangesUnreadable]),
  ];
}

/** A `views` entry that shows more, as a line; it names whose calls when the entry has a `subject`, which a baseline's has not. */
function showsMoreLine(entry: Readonly<Record<string, unknown>>): string {
  const tool = quoted(typeof entry.tool_ref === 'string' ? entry.tool_ref : '');
  return entry.subject === undefined
    ? fill(CARD_TEXT.viewShowsMore, { tool })
    : fill(CARD_TEXT.viewShowsMoreFor, {
        tool,
        subject: subjectText(entry.subject) ?? CARD_TEXT.subjectUnreadable,
      });
}

/** The tool whose arguments are a policy set (`PolicySetProposal`). */
const PROPOSE_POLICY_SET_TOOL = 'tool:noblecloak:propose-policy-set';

const modeOf = (entry: unknown): unknown =>
  isRecord(entry) && isRecord(entry.policy) && isRecord(entry.policy.config)
    ? entry.policy.config.mode
    : undefined;

/** A proposed policy as a line. The contract gives each one subject and one tool; any other form cannot be read. */
function proposedLine(entry: unknown): string | undefined {
  if (!isRecord(entry) || !isRecord(entry.policy)) return undefined;
  const { subjects, targets, config } = entry.policy;
  const tools = isRecord(targets) ? targets.tools : undefined;
  if (!Array.isArray(subjects) || subjects.length !== 1) return undefined;
  if (!Array.isArray(tools) || tools.length !== 1) return undefined;
  const subject = subjectText((subjects as unknown[])[0]);
  const tool = (tools as unknown[])[0];
  if (!isRecord(config) || typeof config.mode !== 'string') return undefined;
  return subject === undefined || typeof tool !== 'string'
    ? undefined
    : fill(CARD_TEXT.policyProposed, { mode: modeText(config.mode), subject, tool: quoted(tool) });
}

/** The agent of a proposal, and the service principal it would act as, as a line. */
function agentLine(agent: unknown): string | undefined {
  if (!isRecord(agent) || typeof agent.id !== 'string') return undefined;
  const { id, principal_id: principal } = agent;
  if (principal === undefined) return fill(CARD_TEXT.agentProposed, { agent: quoted(id) });
  return typeof principal === 'string'
    ? fill(CARD_TEXT.agentBound, { agent: quoted(id), principal: quoted(principal) })
    : undefined;
}

/** A tool to register as a line. Its description, schema and facts are not in it. */
function toolLine(entry: unknown): string | undefined {
  if (!isRecord(entry)) return undefined;
  const { tool_ref: tool, side_effect_level: level } = entry;
  return typeof tool === 'string' && typeof level === 'string'
    ? fill(CARD_TEXT.toolProposed, { tool: quoted(tool), level: quoted(level) })
    : undefined;
}

/** Whether the approval is one that applies a policy set. */
export const isPolicySet = (approval: Readonly<Record<string, unknown>>): boolean =>
  approval.tool_ref === PROPOSE_POLICY_SET_TOOL;

/**
 * Whether `approval.arguments_view` hides a value, or may: it is any view a card has a line about, one that cannot be
 * read included.
 */
export const viewHides = (view: unknown): boolean => viewLines(view).length > 0;

/**
 * An outline of a policy-set proposal, for a message that does not show its whole call: the agent and the service
 * principal it is bound to, each tool grant, each tool to register, and each policy (who it is for, the tool and the
 * mode, the loosest first). At most `MAX_NOTE_ENTRIES` of each, and the rest counted. A part that cannot be read is said
 * to be there. It does not say all that approving would do, so a message with it offers no approve action. No lines for
 * a call of another tool, or for a read without the arguments.
 */
export function proposalOutline(approval: Readonly<Record<string, unknown>>): string[] {
  const args = approval.arguments;
  if (!isPolicySet(approval) || args === undefined) return [];
  const { agent, tool_grants: grants, tools, policies } = isRecord(args) ? args : {};
  const principal = isRecord(agent) ? agent.principal_id : undefined;
  const grantLine = (tool: unknown): string | undefined =>
    typeof tool === 'string' && typeof principal === 'string'
      ? fill(CARD_TEXT.grantProposed, { principal: quoted(principal), tool: quoted(tool) })
      : undefined;
  const read = (
    value: unknown,
    line: (entry: unknown) => string | undefined
  ): (string | undefined)[] =>
    Array.isArray(value) ? (value as unknown[]).map(line) : [undefined];
  const parts = [
    agent === undefined ? [] : [agentLine(agent)],
    grants === undefined ? [] : read(grants, grantLine),
    tools === undefined ? [] : read(tools, toolLine),
    read(Array.isArray(policies) ? loosestFirst(policies, modeOf) : policies, proposedLine),
  ];
  return [
    ...parts.flatMap((part) => capped(part.filter((line) => line !== undefined))),
    ...(parts.flat().includes(undefined) ? [CARD_TEXT.proposalUnreadable] : []),
  ];
}

/**
 * The lines for whoever is about to answer: the spending limits the call is over (rev 23), that the requester is
 * unmatched, what a proposal loosens and what of it has no effect, and that approving shows more.
 */
function decisionLines(approval: Readonly<Record<string, unknown>>): string[] {
  const preview = isRecord(approval.preview) ? approval.preview : {};
  return [
    ...overLimitLines(approval.over_limits).lines,
    ...(approval.requester_match === 'none' ? [CARD_TEXT.requesterUnmatched] : []),
    ...policyChangeLines(approval.preview),
    ...capped(
      recordsOf(preview.views)
        .filter((entry) => entry.shows_more === true)
        .map(showsMoreLine)
    ),
  ];
}

/** The lines of a card. `showsCall` is whether the card carries the arguments. */
export function cardNotes(
  approval: Readonly<Record<string, unknown>>,
  card: { readonly pending: boolean; readonly showsCall: boolean }
): string[] {
  return [
    ...(card.pending ? decisionLines(approval) : []),
    ...(card.showsCall ? viewLines(approval.arguments_view) : []),
  ];
}
