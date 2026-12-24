/**
 * The `edge-issuer` commands: the sign-in issuers whose people an organisation's edge proxies may request
 * approvals for.
 * An issuer is compared exactly, so the `--issuer` value is never trimmed, lower-cased or re-serialised.
 */
import { unlessInterrupted } from './abortable.js';
import { EdgeIssuerApi, ServerError } from './api.js';
import { boolFlag, requireString, requireUuid, type ParsedFlags } from './args.js';
import { emitJson, sessionOptions, table } from './commands.js';
import { resolveConfig, type Config } from './config.js';
import { CliError, EXIT } from './errors.js';
import type { Io } from './io.js';
import { edgeIssuerTarget, withTargetSession } from './session.js';
import { oneLine } from './terminal.js';

const MAX_ISSUER_LENGTH = 1024;

/** What removal does, said before the confirmation and after the removal. */
const REMOVAL =
  "New approvals for that provider's people stop within 5 minutes; those already recorded are kept.";

/**
 * True for an issuer the server accepts: an `https://` URL in printable ASCII with no whitespace, at most
 * 1024 characters, with no username, password, query or fragment.
 */
function isIssuer(value: string): boolean {
  if (value.length > MAX_ISSUER_LENGTH || !/^[!-~]*$/.test(value)) return false;
  if (!value.startsWith('https://') || /[?#]/.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.username === '' && url.password === '';
}

/** `--issuer` as typed. The refusal does not repeat the value, which may hold a password. */
function requireIssuer(flags: ParsedFlags): string {
  const value = requireString(flags, 'issuer');
  if (!isIssuer(value)) {
    throw new CliError(
      EXIT.usage,
      `--issuer must be an https URL in printable ASCII, at most ${String(MAX_ISSUER_LENGTH)} characters, with no username, password, query or fragment.`
    );
  }
  return value;
}

/** Runs `use` in a session signed in for the edge-issuer scope. */
function withApi<T>(
  flags: ParsedFlags,
  io: Io,
  config: Config,
  use: (api: EdgeIssuerApi) => Promise<T>
): Promise<T> {
  return withTargetSession(io, config, edgeIssuerTarget(config), sessionOptions(flags), (token) =>
    use(new EdgeIssuerApi(io, config, token))
  );
}

export async function listIssuersCommand(flags: ParsedFlags, io: Io): Promise<void> {
  const orgId = requireUuid(flags, 'org');
  const config = resolveConfig(flags, io);
  const issuers = await withApi(flags, io, config, (api) => api.list(orgId));
  if (boolFlag(flags, 'json')) {
    emitJson(io, { edge_issuers: issuers });
    return;
  }
  if (issuers.length === 0) {
    io.stdout('No sign-in issuers.\n');
    return;
  }
  const rows = issuers.map((i) => [i.id, i.issuer, i.added_by, i.created_at].map(oneLine));
  io.stdout(`${table([['ID', 'ISSUER', 'ADDED_BY', 'CREATED_AT'], ...rows])}\n`);
}

export async function addIssuerCommand(flags: ParsedFlags, io: Io): Promise<void> {
  const orgId = requireUuid(flags, 'org');
  const issuer = requireIssuer(flags);
  const config = resolveConfig(flags, io);
  // Undefined when the issuer is already registered, which is a success.
  const added = await withApi(flags, io, config, async (api) => {
    try {
      return await api.add(orgId, issuer);
    } catch (error) {
      if (
        error instanceof ServerError &&
        error.status === 409 &&
        error.code === 'EDGE_ISSUER_EXISTS'
      ) {
        return undefined;
      }
      throw error;
    }
  });
  if (boolFlag(flags, 'json')) {
    emitJson(io, {
      added: added !== undefined,
      ...(added === undefined ? {} : { id: added.id }),
      org_id: orgId,
      issuer,
    });
    return;
  }
  io.stdout(
    added === undefined
      ? `The sign-in issuer ${issuer} is already registered.\n`
      : `Registered the sign-in issuer ${issuer} for organisation ${orgId}.\n`
  );
}

const withoutSlashes = (value: string): string => value.replace(/\/+$/, '');

export async function removeIssuerCommand(flags: ParsedFlags, io: Io): Promise<void> {
  const orgId = requireUuid(flags, 'org');
  const issuer = requireIssuer(flags);
  const yes = boolFlag(flags, 'yes');
  if (!yes && !io.stdinIsTTY) {
    throw new CliError(
      EXIT.usage,
      'Refusing to remove without a terminal to confirm on; pass --yes.'
    );
  }
  const config = resolveConfig(flags, io);
  const removed = await withApi(flags, io, config, async (api) => {
    const registered = await api.list(orgId);
    const found = registered.find((i) => i.issuer === issuer);
    if (found === undefined) {
      const near = registered.find((i) => withoutSlashes(i.issuer) === withoutSlashes(issuer));
      const hint =
        near === undefined
          ? ''
          : ` Registered with a different trailing slash: ${oneLine(near.issuer)} (pass it exactly to remove it).`;
      throw new CliError(
        EXIT.failed,
        `No sign-in issuer ${issuer} is registered for organisation ${orgId}.${hint}`
      );
    }
    if (!yes) {
      const answer = await unlessInterrupted(
        io,
        io.readLine(
          `Remove the sign-in issuer ${issuer} from organisation ${orgId}? ${REMOVAL} [y/N] `
        ),
        'The issuer was not removed.'
      );
      if (!/^y(es)?$/i.test(answer.trim())) throw new CliError(EXIT.usage, 'Not removed.');
    }
    await api.remove(orgId, found.id);
    return found;
  });
  if (boolFlag(flags, 'json')) {
    emitJson(io, { removed: true, id: removed.id, org_id: orgId, issuer });
    return;
  }
  io.stdout(`Removed the sign-in issuer ${issuer}.\n${REMOVAL}\n`);
}
