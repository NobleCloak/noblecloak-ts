/** A tool reference split into the tool and where it comes from. The service sends no display name for a tool. */
export interface ToolParts {
  readonly tool: string;
  /** The namespace of `ext:billing:issue_refund` (`ext:billing`), or the server of `mcp:{server}/{surface}/{tool}`. */
  readonly source?: string;
}

/**
 * `mcp:{server}/{surface}/{tool}` is the tool and its server (the tool may itself hold `:`). Any other reference is
 * split at its last `:`, the part before it being the source. The tool is shown as the service wrote it, so
 * `issue_refund` and `issue-refund` stay different. A reference with no `:` is the tool alone.
 */
export function toolParts(toolRef: string): ToolParts {
  const mcp = /^mcp:([^/]+)\/([^/]+)\/(.+)$/.exec(toolRef);
  if (mcp?.[1] !== undefined && mcp[3] !== undefined) return { tool: mcp[3], source: mcp[1] };
  const colon = toolRef.lastIndexOf(':');
  if (colon > 0 && colon < toolRef.length - 1) {
    return { tool: toolRef.slice(colon + 1), source: toolRef.slice(0, colon) };
  }
  return { tool: toolRef };
}

/** The `int_<provider>_…` providers this version names; any other provider stays part of the action's words. */
const KNOWN_PROVIDERS: Readonly<Record<string, string>> = {
  gmail: 'Gmail',
  gcal: 'Google Calendar',
  github: 'GitHub',
  slack: 'Slack',
  stripe: 'Stripe',
  square: 'Square',
  sandbox: 'Sandbox',
};

/** What a tool segment may be made of to be turned into words; anything else keeps the quoted form of `refPartText`. */
const HUMANIZABLE = /^[A-Za-z0-9_.-]+$/;

/** A tool reference in words: the action, where it comes from, and whether the tool could be turned into words. */
export interface ToolWords {
  /** `send email` for `send_email`; the segment as written when `humanized` is false. */
  readonly action: string;
  /** `Gmail` for `int_gmail_…`, the server of an `mcp:` reference, or the namespace of `ext:ns:tool`. Raw text. */
  readonly source?: string;
  /** False when the tool segment holds anything beyond letters, digits and `_ . -`: the caller keeps the quoted form. */
  readonly humanized: boolean;
  /** True only when `source` is the friendly name of an `int_<known provider>` prefix; any other source is the service's own text. */
  readonly providerSource?: boolean;
}

/** A name as its letters and digits alone, lower-cased: `Google_Calendar` and `google calendar` are one name. */
const bare = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Whether `text` reads as a provider this version names (a key or a friendly name): letter case and whatever is
 * neither a letter nor a digit are left out of the comparison, so `GitHub.`, `git-hub` and `google_calendar` do too.
 */
export function isProviderName(text: string): boolean {
  const read = bare(text);
  return Object.entries(KNOWN_PROVIDERS).some(([key, name]) => key === read || bare(name) === read);
}

const words = (segment: string): string => segment.replace(/[_-]+/g, ' ').trim();

const result = (action: string, humanized: boolean, source: string | undefined): ToolWords =>
  source === undefined ? { action, humanized } : { action, source, humanized };

/**
 * A tool reference as `{ action, source }` words: `int_gmail_send_email` is `send email` from `Gmail`,
 * `mcp:planes/tools/create-task` is `create task` from `planes`. Only a tool segment made of `[A-Za-z0-9_.-]` is
 * turned into words; any other (a space, a bracket, a look-alike) is returned as written with `humanized: false`.
 * The result is raw text: the caller escapes and isolates it.
 */
export function humanizeTool(toolRef: string): ToolWords {
  const parts = toolParts(toolRef);
  if (!HUMANIZABLE.test(parts.tool)) return result(parts.tool, false, parts.source);
  // `int_` marks an integration tool; its provider is the source only when this version names it.
  const prefixed = parts.source === undefined ? /^int_(([^_]+)_.+)$/.exec(parts.tool) : null;
  const provider = prefixed?.[2];
  if (prefixed?.[1] !== undefined && provider !== undefined) {
    const friendly = Object.hasOwn(KNOWN_PROVIDERS, provider)
      ? KNOWN_PROVIDERS[provider]
      : undefined;
    if (friendly !== undefined) {
      const rest = words(prefixed[1].slice(provider.length + 1));
      return rest === ''
        ? result(parts.tool, false, undefined)
        : { action: rest, source: friendly, humanized: true, providerSource: true };
    }
    return result(words(prefixed[1]), true, undefined);
  }
  const action = words(parts.tool);
  return result(action === '' ? parts.tool : action, action !== '', parts.source);
}
