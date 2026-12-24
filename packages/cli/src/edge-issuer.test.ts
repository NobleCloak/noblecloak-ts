import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { USAGE } from './cli.js';
import { config, run } from './harness.test-support.js';
import {
  ACCESS_TOKEN,
  CODE,
  ORG,
  REFRESH_TOKEN,
  edgeIssuer,
  startStub,
  type Stub,
} from './stub.test-support.js';

const ISSUER = 'https://login.example.com/tenant';
const base = `/organizations/${ORG}/edge-issuers`;

let stub: Stub;

beforeEach(async () => {
  stub = await startStub();
});

afterEach(async () => {
  await stub.close();
});

const apiCalls = (): string[] =>
  stub.requests
    .filter((r) => r.path.startsWith('/organizations/'))
    .map((r) => `${r.method} ${r.path}`);

const revocations = (): (string | null)[] =>
  stub.requests
    .filter((r) => r.path === '/auth/oauth/revoke')
    .map((r) => r.form?.get('token') ?? null);

const listArgs = (): string[] => ['edge-issuer', 'list', '--org', ORG, ...config(stub)];
const addArgs = (issuer = ISSUER): string[] => [
  'edge-issuer',
  'add',
  '--org',
  ORG,
  '--issuer',
  issuer,
  ...config(stub),
];
const removeArgs = (issuer = ISSUER): string[] => [
  'edge-issuer',
  'remove',
  '--org',
  ORG,
  '--issuer',
  issuer,
  ...config(stub),
];

/** Registers `issuer` in the stub and returns its id. */
const seed = (issuer: string): string => {
  const record = edgeIssuer(issuer);
  stub.edgeIssuers.push(record);
  return String(record.id);
};

const json = (text: string): unknown => JSON.parse(text);

describe('edge-issuer sign-in', () => {
  it('asks for edge_issuers:manage alone, on the admin audience, and ends the session', async () => {
    const result = await run(stub, listArgs());
    expect(result.code, result.stderr).toBe(0);
    const params = result.opened[0]?.searchParams;
    expect(params?.get('scope')).toBe('edge_issuers:manage');
    expect(params?.get('resource')).toBe('https://admin.example.com');
    expect(stub.requests.find((r) => r.path === base)?.authorization).toBe(
      `Bearer ${ACCESS_TOKEN}`
    );
    expect(revocations()).toEqual([REFRESH_TOKEN]);
  });

  it('leaves the scope of the sp commands as it was', async () => {
    const result = await run(stub, ['sp', 'list', '--org', ORG, ...config(stub)]);
    expect(result.opened[0]?.searchParams.get('scope')).toBe('service_principals:manage');
  });

  it('says the deployment does not support the command when it does not offer the scope', async () => {
    stub.scopesSupported = ['module_api', 'service_principals:manage'];
    const result = await run(stub, listArgs());
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      'does not offer the edge_issuers:manage scope: it does not support noblecloak edge-issuer.'
    );
    expect(result.stderr).not.toContain('admin API is not enabled');
    expect(result.opened).toHaveLength(0);
  });

  it('keeps the sp message when the sp scope is missing', async () => {
    stub.scopesSupported = ['module_api'];
    const result = await run(stub, ['sp', 'list', '--org', ORG, ...config(stub)]);
    expect(result.stderr).toContain('its admin API is not enabled.');
  });

  it('uses --user-token-file instead of signing in', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-edge-'));
    try {
      const path = join(dir, 'token');
      await writeFile(path, 'file-token\n');
      await chmod(path, 0o600);
      const result = await run(stub, [...listArgs(), '--user-token-file', path]);
      expect(result.code, result.stderr).toBe(0);
      expect(result.opened).toHaveLength(0);
      expect(stub.requests.map((r) => r.authorization)).toEqual(['Bearer file-token']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('prints the URL and opens nothing with --no-open', async () => {
    const result = await run(stub, [...listArgs(), '--no-open'], { printedUrlOnly: true });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toContain('/auth/oauth/authorize?');
  });
});

describe('edge-issuer list', () => {
  it('says so when there are none, in text and in JSON', async () => {
    const text = await run(stub, listArgs());
    expect(text.code, text.stderr).toBe(0);
    expect(text.stdout).toBe('No sign-in issuers.\n');
    const asJson = await run(stub, [...listArgs(), '--json']);
    expect(asJson.code).toBe(0);
    expect(json(asJson.stdout)).toEqual({ edge_issuers: [] });
  });

  it('prints a table, and the whole records with --json', async () => {
    const id = seed(ISSUER);
    const text = await run(stub, listArgs());
    expect(text.code, text.stderr).toBe(0);
    const lines = text.stdout.trimEnd().split('\n');
    expect(lines[0]).toMatch(/^ID\s+ISSUER\s+ADDED_BY\s+CREATED_AT$/);
    expect(lines[1]).toMatch(
      new RegExp(`^${id}\\s+${ISSUER}\\s+user-1\\s+2026-12-01T00:00:00.000Z$`)
    );
    expect(apiCalls()).toEqual([`GET ${base}`]);
    const asJson = await run(stub, [...listArgs(), '--json']);
    expect(json(asJson.stdout)).toEqual({ edge_issuers: stub.edgeIssuers });
  });

  it('keeps server text on its own line and free of control characters', async () => {
    seed('https://a.example.com/\u001b[2K\nRemoved.\u202e');
    const result = await run(stub, listArgs());
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout.trimEnd().split('\n')).toHaveLength(2);
    // eslint-disable-next-line no-control-regex
    expect(result.stdout).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202e]/);
    const asJson = await run(stub, [...listArgs(), '--json']);
    expect(json(asJson.stdout)).toEqual({ edge_issuers: stub.edgeIssuers });
    expect(asJson.stdout).not.toContain('\u202e');
  });

  it.each([
    ['the list is missing', {}],
    ['a record is not an object', { edge_issuers: [1] }],
    ['a member is missing', { edge_issuers: [{ id: 'x' }] }],
  ])('exits 1 when %s', async (_name, data) => {
    stub.overrides.set('GET edge-issuers', { status: 200, body: { success: true, data } });
    const result = await run(stub, listArgs());
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('Unexpected response');
  });
});

describe('edge-issuer add', () => {
  it.each([ISSUER, `${ISSUER}/`, 'https://Login.Example.com:443/A%2fb/../c//'])(
    'sends %s byte for byte as typed',
    async (issuer) => {
      const result = await run(stub, addArgs(issuer));
      expect(result.code, result.stderr).toBe(0);
      const post = stub.requests.find((r) => r.method === 'POST' && r.path === base);
      expect(post?.json).toEqual({ issuer });
      expect(result.stdout).toContain(`Registered the sign-in issuer ${issuer}`);
    }
  );

  it('prints JSON with --json', async () => {
    const result = await run(stub, [...addArgs(), '--json']);
    expect(result.code, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({
      added: true,
      id: stub.edgeIssuers[0]?.id,
      org_id: ORG,
      issuer: ISSUER,
    });
  });

  it('succeeds and says so when the issuer is already registered', async () => {
    expect((await run(stub, addArgs())).code).toBe(0);
    const again = await run(stub, addArgs());
    expect(again.code, again.stderr).toBe(0);
    expect(again.stdout).toBe(`The sign-in issuer ${ISSUER} is already registered.\n`);
    const asJson = await run(stub, [...addArgs(), '--json']);
    expect(asJson.code).toBe(0);
    expect(json(asJson.stdout)).toEqual({ added: false, org_id: ORG, issuer: ISSUER });
    expect(stub.edgeIssuers).toHaveLength(1);
  });

  it.each([
    [409, 'CONFLICT'],
    [400, 'EDGE_ISSUER_EXISTS'],
  ])('treats a %i %s as an error', async (status, code) => {
    stub.overrides.set('POST edge-issuers', {
      status,
      body: { success: false, error: { code, message: 'because' } },
    });
    const result = await run(stub, addArgs());
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`${String(status)} ${code}: because`);
  });
});

describe('edge-issuer usage errors', () => {
  it.each([
    'http://login.example.com',
    'http://127.0.0.1:9',
    'HTTPS://login.example.com',
    'login.example.com',
    'https://',
    'https://login.example.com/a?',
    'https://login.example.com/a?x=1',
    'https://login.example.com/a#f',
    'https://login.example.com/a b',
    'https://login.example.com/\n',
    ' https://login.example.com',
    'https://lögin.example.com',
    `https://login.example.com/${'a'.repeat(1024)}`,
    'https://admin:hunter2@login.example.com',
    'https://hunter2@login.example.com',
    'https://:hunter2@login.example.com',
  ])('refuses %j before any request, on add and on remove', async (issuer) => {
    for (const argv of [addArgs(issuer), [...removeArgs(issuer), '--yes']]) {
      const result = await run(stub, argv);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('--issuer must be');
      expect(result.stderr + result.stdout).not.toContain('hunter2');
      expect(result.opened).toHaveLength(0);
    }
    expect(stub.requests).toHaveLength(0);
  });

  const secretUrl = 'https://admin:hunter2@login.example.com';
  it.each([
    [['edge-issuer', 'add', '--org', ORG, secretUrl], 'Unexpected argument.'],
    [['edge-issuer', 'remove', '--org', ORG, '--yes', secretUrl], 'Unexpected argument.'],
    [['edge-issuer', 'list', 'hunter2'], 'Unexpected argument.'],
    [['edge-issuer', secretUrl], 'Unknown command after "edge-issuer".'],
    [['edge-issuer', 'hunter2@login.example.com'], 'Unknown command after "edge-issuer".'],
    [
      ['edge-issuer', 'https://login.example.com/?secret=hunter2'],
      'Unknown command after "edge-issuer".',
    ],
    [['edge-issuer', 'add', '--org', ORG, `--issuer${secretUrl}`], 'Unknown option.'],
    [['edge-issuer', 'remove', '--org', ORG, `--issuer${secretUrl}`], 'Unknown option.'],
  ])('does not repeat a stray argument (%j)', async (argv, message) => {
    const result = await run(stub, [...argv, ...config(stub)]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(message);
    expect(result.stderr + result.stdout).not.toContain('hunter2');
    expect(stub.requests).toHaveLength(0);
  });

  it('accepts an issuer of exactly 1024 characters', async () => {
    const issuer = `https://login.example.com/${'a'.repeat(1024 - 26)}`;
    expect(issuer).toHaveLength(1024);
    const result = await run(stub, addArgs(issuer));
    expect(result.code, result.stderr).toBe(0);
  });

  it.each([
    [['edge-issuer', 'list'], 'Missing --org.'],
    [['edge-issuer', 'list', '--org', 'acme'], '--org must be a UUID.'],
    [['edge-issuer', 'add', '--org', ORG], 'Missing --issuer.'],
    [['edge-issuer', 'remove', '--org', ORG, '--yes'], 'Missing --issuer.'],
    [['edge-issuer', 'list', '--org', ORG, '--issuer', ISSUER], '--issuer'],
    [['edge-issuer', 'add', '--org', ORG, '--issuer', ISSUER, '--yes'], '--yes'],
    [['edge-issuer', 'nope'], 'Unknown command "edge-issuer nope"'],
    [['edge-issuer', 'toString'], 'Unknown command "edge-issuer toString"'],
  ])('exits 2 for %j', async (argv, message) => {
    const result = await run(stub, [...argv, ...config(stub)]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(message);
    expect(stub.requests).toHaveLength(0);
  });

  it('prints the help, which lists the commands', async () => {
    for (const argv of [
      ['edge-issuer'],
      ['edge-issuer', '--help'],
      ['edge-issuer', '-h'],
      ['edge-issuer', 'add', '--help'],
    ]) {
      const result = await run(stub, argv);
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(USAGE);
    }
    for (const command of ['list', 'add', 'remove']) {
      expect(USAGE).toContain(`noblecloak edge-issuer ${command}`);
    }
  });
});

describe('edge-issuer remove', () => {
  it('removes the exact match with --yes, in text and in JSON', async () => {
    const slashed = seed(`${ISSUER}/`);
    const id = seed(ISSUER);
    const text = await run(stub, [...removeArgs(), '--yes']);
    expect(text.code, text.stderr).toBe(0);
    expect(apiCalls()).toEqual([`GET ${base}`, `DELETE ${base}/${id}`]);
    expect(text.stdout).toContain(`Removed the sign-in issuer ${ISSUER}.`);
    expect(text.stdout).toContain('already recorded are kept');
    expect(text.prompts).toHaveLength(0);

    stub.requests.length = 0;
    const asJson = await run(stub, [...removeArgs(`${ISSUER}/`), '--yes', '--json']);
    expect(asJson.code, asJson.stderr).toBe(0);
    expect(json(asJson.stdout)).toEqual({
      removed: true,
      id: slashed,
      org_id: ORG,
      issuer: `${ISSUER}/`,
    });
    expect(stub.edgeIssuers).toEqual([]);
  });

  it('on a terminal says what removal does, and removes after a yes', async () => {
    seed(ISSUER);
    const result = await run(stub, removeArgs(), { stdinIsTTY: true, answers: ['y'] });
    expect(result.code, result.stderr).toBe(0);
    expect(result.prompts[0]).toContain(ISSUER);
    expect(result.prompts[0]).toContain(ORG);
    expect(result.prompts[0]).toContain("New approvals for that provider's people stop");
    expect(result.prompts[0]).toContain('already recorded are kept');
    expect(stub.edgeIssuers).toEqual([]);
  });

  it.each(['n', '', 'no', 'yep', 'nay yes'])('does not remove after %j', async (answer) => {
    seed(ISSUER);
    const result = await run(stub, removeArgs(), { stdinIsTTY: true, answers: [answer] });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Not removed.');
    expect(apiCalls()).toEqual([`GET ${base}`]);
    expect(stub.edgeIssuers).toHaveLength(1);
  });

  it.each(['yes', 'Y', ' y '])('removes after %j', async (answer) => {
    seed(ISSUER);
    const result = await run(stub, removeArgs(), { stdinIsTTY: true, answers: [answer] });
    expect(result.code, result.stderr).toBe(0);
    expect(stub.edgeIssuers).toEqual([]);
  });

  it.each([[[]], [['--json']]])(
    'is refused without a terminal or --yes, before any request (%j)',
    async (extra) => {
      seed(ISSUER);
      const result = await run(stub, [...removeArgs(), ...extra]);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('pass --yes');
      expect(result.stdout).toBe('');
      expect(result.opened).toHaveLength(0);
      expect(stub.requests).toHaveLength(0);
    }
  );

  it.each([[[]], [['--json']]])(
    'exits 1 and changes nothing when no issuer matches (%j)',
    async (extra) => {
      seed('https://other.example.com');
      const result = await run(stub, [...removeArgs(), '--yes', ...extra]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        `No sign-in issuer ${ISSUER} is registered for organisation ${ORG}.`
      );
      expect(result.stderr).not.toContain('trailing slash');
      expect(result.stdout).toBe('');
      expect(apiCalls()).toEqual([`GET ${base}`]);
      expect(revocations()).toHaveLength(1);
    }
  );

  it.each([
    [ISSUER, `${ISSUER}/`],
    [`${ISSUER}/`, ISSUER],
  ])('for %s names the registered %s that differs by a slash', async (typed, registered) => {
    seed(registered);
    const result = await run(stub, [...removeArgs(typed), '--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      `Registered with a different trailing slash: ${registered} (pass it exactly to remove it).`
    );
    expect(apiCalls()).toEqual([`GET ${base}`]);
  });

  it('leaves alone issuers that differ from the typed one only in case, port or encoding', async () => {
    const near = [
      'https://Login.example.com/tenant',
      'https://login.example.com:443/tenant',
      'https://login.example.com/Tenant',
      'https://login.example.com/%74enant',
    ];
    for (const issuer of near) seed(issuer);
    const result = await run(stub, [...removeArgs(), '--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`No sign-in issuer ${ISSUER} is registered`);
    expect(apiCalls()).toEqual([`GET ${base}`]);
    expect(stub.edgeIssuers.map((i) => i.issuer)).toEqual(near);
  });

  it('exits 1 when the issuer is gone by the time it is removed', async () => {
    seed(ISSUER);
    stub.overrides.set('DELETE edge-issuers', {
      status: 404,
      body: { success: false, error: { code: 'NOT_FOUND', message: 'gone' } },
    });
    const result = await run(stub, [...removeArgs(), '--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('404 NOT_FOUND: gone');
  });
});

describe('edge-issuer failures', () => {
  const commands = [
    ['list', 'GET edge-issuers', listArgs],
    ['add', 'POST edge-issuers', () => addArgs()],
    ['remove', 'DELETE edge-issuers', () => [...removeArgs(), '--yes']],
  ] as const;

  it.each(commands)('%s maps 401 to 3 and 403 to 4', async (_name, key, args) => {
    seed(key === 'POST edge-issuers' ? 'https://other.example.com' : ISSUER);
    for (const [status, code] of [
      [401, 3],
      [403, 4],
    ] as const) {
      stub.overrides.set(key, {
        status,
        body: { success: false, error: { code: 'NOPE', message: 'no' } },
      });
      const result = await run(stub, args());
      expect(result.code, result.stderr).toBe(code);
    }
    expect(revocations()).toHaveLength(2);
  });

  it.each(commands)('%s reports a dropped connection', async (name, key, args) => {
    seed(name === 'add' ? 'https://other.example.com' : ISSUER);
    stub.resets.add(key);
    const result = await run(stub, args());
    expect(result.code).toBe(1);
    if (name === 'list') {
      expect(result.stderr).toContain('Cannot reach the server');
    } else {
      expect(result.stderr).toContain(
        'may or may not have applied the request: run noblecloak edge-issuer list to check.'
      );
      expect(result.stderr).not.toContain('sp list');
    }
    expect(revocations()).toHaveLength(1);
  });

  it.each(commands)('%s exits 3 on Ctrl-C during the request', async (name, key, args) => {
    seed(name === 'add' ? 'https://other.example.com' : ISSUER);
    const abort = new AbortController();
    stub.hangs.set(key, () => {
      abort.abort();
    });
    const result = await run(stub, args(), { signal: abort.signal });
    expect(result.code).toBe(3);
    expect(result.stderr).toContain(
      name === 'list' ? 'Nothing was changed.' : 'run noblecloak edge-issuer list to check.'
    );
    expect(revocations()).toHaveLength(1);
  });

  it.each([
    ['add', 'POST edge-issuers', 201, ''],
    ['add', 'POST edge-issuers', 201, {}],
    ['remove', 'DELETE edge-issuers', 200, ''],
    ['remove', 'DELETE edge-issuers', 200, { success: true }],
    ['add', 'POST edge-issuers', 201, { success: true, data: null }],
    ['remove', 'DELETE edge-issuers', 200, { success: true, data: null }],
  ])(
    '%s says it may have been applied when a success answer has no data (%s %i %j)',
    async (name, key, status, body) => {
      seed(name === 'add' ? 'https://other.example.com' : ISSUER);
      stub.overrides.set(key, { status, body });
      const result = await run(stub, name === 'add' ? addArgs() : [...removeArgs(), '--yes']);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        'Unexpected response from the server: the body has no data. The server may or may not have applied the request: run noblecloak edge-issuer list to check.'
      );
      expect(result.stdout).toBe('');
    }
  );

  it.each([
    ['add', 'POST edge-issuers', 201, { success: true, data: {} }, 'id is missing.'],
    ['add', 'POST edge-issuers', 502, {}, 'The server answered 502 UNKNOWN: no message.'],
    ['add', 'POST edge-issuers', 503, 'busy', 'The server answered 503 UNKNOWN: no message.'],
    ['remove', 'DELETE edge-issuers', 504, 'late', 'The server answered 504 UNKNOWN: no message.'],
  ])(
    '%s says it may have been applied when the answer cannot tell (%s %i %j)',
    async (name, key, status, body, message) => {
      seed(name === 'add' ? 'https://other.example.com' : ISSUER);
      stub.overrides.set(key, { status, body });
      const result = await run(stub, name === 'add' ? addArgs() : [...removeArgs(), '--yes']);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        `${message} The server may or may not have applied the request: run noblecloak edge-issuer list to check.`
      );
    }
  );

  it('does not say it may have been applied when a gateway fails list, or the server refuses add', async () => {
    stub.overrides.set('GET edge-issuers', { status: 502, body: {} });
    stub.overrides.set('POST edge-issuers', {
      status: 400,
      body: { success: false, error: { code: 'NOPE', message: 'no' } },
    });
    for (const argv of [listArgs(), addArgs()]) {
      const result = await run(stub, argv);
      expect(result.code).toBe(1);
      expect(result.stderr).not.toContain('may or may not');
    }
  });

  it('does not say a change may have been applied when list gets no data', async () => {
    stub.overrides.set('GET edge-issuers', { status: 200, body: {} });
    const result = await run(stub, listArgs());
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('the body has no data.');
    expect(result.stderr).not.toContain('may or may not');
  });

  it('exits 3 on Ctrl-C at the remove prompt and removes nothing', async () => {
    seed(ISSUER);
    const abort = new AbortController();
    const result = await run(stub, removeArgs(), {
      stdinIsTTY: true,
      signal: abort.signal,
      onPrompt: () => {
        abort.abort();
      },
    });
    expect(result.code).toBe(3);
    expect(result.stderr).toContain('The issuer was not removed.');
    expect(apiCalls()).toEqual([`GET ${base}`]);
    expect(revocations()).toHaveLength(1);
  });

  it('prints no secret', async () => {
    const result = await run(stub, addArgs());
    const output = result.stdout + result.stderr;
    for (const secret of [CODE, ACCESS_TOKEN, REFRESH_TOKEN, stub.verifier ?? 'unset']) {
      expect(output).not.toContain(secret);
    }
  });
});
