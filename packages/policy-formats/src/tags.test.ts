/**
 * Contract rev 21 policy tags and rule tags in Cedar and AGT: a policy's `tags` ride verbatim in
 * `@noblecloak_tags` (a JCS array) and a rule's inside `@noblecloak_rules`, so an import restores the exact policy,
 * order included. Cedar has no approval routing, so each is reported lossy (not enforced). A tag outside
 * `^[a-z0-9][a-z0-9_-]{0,39}$`, or more than 8 on a policy or on a rule, is unsupported at its path.
 */
import { describe, expect, it } from 'vitest';

import { exportAgt } from './agt/export.js';
import { canonicalPolicy } from './canonical.js';
import { exportCedar } from './export.js';
import { asExportable, cedar } from './fixtures.test-support.js';
import { importAgt, importCedar } from './import.js';
import type { ExportablePolicy, ToolInvocationConfig } from './types.js';
import { toolInvocationProblems } from './validate.js';

const ORG = [{ type: 'organization' as const }];
const GT = { fact: 'amount', op: 'gt' as const, value: 100 };

// A deliberately malformed config (a tag outside the format, tags that are not an array): the types forbid it,
// so it is built through this cast. Every valid config below is a typed literal.
function malformed(value: Record<string, unknown>): ToolInvocationConfig {
  return value as unknown as ToolInvocationConfig;
}

function policy(value: ToolInvocationConfig, id = 'p'): ExportablePolicy {
  return { id, kind: 'tool_invocation', subjects: ORG, targets: { tools: ['t1'] }, config: value };
}

const tagged = policy({
  mode: 'ask',
  tags: ['finance', 'eu'],
  rules: [{ when: [GT], then: 'ask', tags: ['refunds', 'a_b-c'] }],
});

const unsupportedPaths = (value: Record<string, unknown>): string[] =>
  exportCedar([policy(malformed(value))]).unsupported.map((entry) => entry.path);

describe('policy and rule tags in Cedar and AGT', () => {
  it('round-trips policy tags and rule tags exactly, order included, in Cedar and in AGT', async () => {
    const cedarBack = await importCedar(exportCedar([tagged]).text, { cedar });
    expect(cedarBack.unsupported).toEqual([]);
    expect(cedarBack.conflicts).toEqual([]);
    const [fromCedar] = cedarBack.policies.map(asExportable);
    expect(fromCedar?.config).toEqual(tagged.config);
    expect(fromCedar && canonicalPolicy(fromCedar)).toBe(canonicalPolicy(tagged));

    const agtBack = await importAgt(exportAgt([tagged], []).text, { cedar });
    expect(agtBack.unsupported).toEqual([]);
    expect(agtBack.conflicts).toEqual([]);
    const [fromAgt] = agtBack.policies.map(asExportable);
    expect(fromAgt?.config).toEqual(tagged.config);
  });

  it('writes policy tags as @noblecloak_tags with a JCS array and keeps the statement', () => {
    const plain = exportCedar([policy({ mode: 'ask' })]).text;
    const withTags = exportCedar([policy({ mode: 'ask', tags: ['finance', 'eu'] })]).text;
    expect(withTags).toContain('@noblecloak_tags("[\\"finance\\",\\"eu\\"]")');
    const statement = (text: string): string => text.replace(/^\/\/.*\n/gm, '');
    expect(
      statement(withTags).replace(/@noblecloak_tags\("\[\\"finance\\",\\"eu\\"\]"\)\n?\s*/, '')
    ).toBe(statement(plain));
  });

  it('writes no @noblecloak_tags for a config without tags', () => {
    expect(exportCedar([policy({ mode: 'ask' })]).text).not.toContain('noblecloak_tags');
  });

  it('keeps tags on a policy that does not ask, and an empty list', async () => {
    for (const value of [
      { mode: 'deny', tags: ['x'] },
      { mode: 'deny', tags: [] },
    ] satisfies ToolInvocationConfig[]) {
      const original = policy(value);
      const back = await importCedar(exportCedar([original]).text, { cedar });
      expect(back.unsupported).toEqual([]);
      expect(back.policies.map(asExportable)[0]?.config).toEqual(original.config);
    }
  });

  it('reports policy tags lossy by member, and rule tags with the rules', () => {
    const { lossy } = exportCedar([tagged]);
    const reasons = Object.fromEntries(lossy.map((entry) => [entry.path, entry.reason]));
    expect(reasons['/0/config/tags']).toBe(
      'kept in @noblecloak_tags only; a Cedar engine does not enforce it'
    );
    expect(reasons['/0/config/rules']).toContain('@noblecloak_rules');
    expect(
      exportCedar([policy({ mode: 'ask' })]).lossy.some((entry) => entry.path.endsWith('tags'))
    ).toBe(false);
  });

  it('refuses a policy tag outside the format at /config/tags/N', () => {
    for (const bad of ['Bad', 'x y', '', '-x', '_x', 'a'.repeat(41), 'é', 7, null]) {
      const value = { mode: 'ask', tags: ['ok', bad] };
      expect(unsupportedPaths(value), String(bad)).toEqual(['/0/config/tags/1']);
      expect(
        toolInvocationProblems(policy(malformed(value))).map((problem) => problem.path),
        String(bad)
      ).toEqual(['/config/tags/1']);
    }
    expect(unsupportedPaths({ mode: 'ask', tags: ['a'.repeat(40), '0', 'a-b_c'] })).toEqual([]);
  });

  it('refuses tags that are not an array, and more than 8, at /config/tags', () => {
    expect(unsupportedPaths({ mode: 'ask', tags: 'finance' })).toEqual(['/0/config/tags']);
    expect(unsupportedPaths({ mode: 'ask', tags: { 0: 'a' } })).toEqual(['/0/config/tags']);
    const nine = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    expect(unsupportedPaths({ mode: 'ask', tags: nine })).toEqual(['/0/config/tags']);
    expect(unsupportedPaths({ mode: 'ask', tags: nine.slice(0, 8) })).toEqual([]);
  });

  it('refuses a rule tag outside the format at /config/rules/N/tags/M, and more than 8 at /config/rules/N/tags', () => {
    const rule = (tags: unknown): Record<string, unknown> => ({
      mode: 'ask',
      rules: [{ when: [GT], then: 'ask', tags }],
    });
    expect(unsupportedPaths(rule(['x y']))).toEqual(['/0/config/rules/0/tags/0']);
    expect(unsupportedPaths(rule(['ok', 'Bad']))).toEqual(['/0/config/rules/0/tags/1']);
    expect(unsupportedPaths(rule('refunds'))).toEqual(['/0/config/rules/0/tags']);
    expect(unsupportedPaths(rule(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']))).toEqual([
      '/0/config/rules/0/tags',
    ]);
    expect(unsupportedPaths(rule(['refunds']))).toEqual([]);
  });

  it('an annotation that is not a valid tag list is unsupported on import', async () => {
    const text = exportCedar([policy({ mode: 'deny', tags: ['finance'] })]).text;
    for (const bad of ['"nope"', '"[\\"Bad\\"]"', '"[1]"', '"{}"']) {
      const imported = await importCedar(
        text.replace(/@noblecloak_tags\("[^\n]*"\)/, `@noblecloak_tags(${bad})`),
        { cedar }
      );
      expect(imported.policies, bad).toEqual([]);
      expect(
        imported.unsupported.map((entry) => entry.path),
        bad
      ).toEqual(['/policies/0/annotations/noblecloak_tags']);
    }
  });

  it('decodes a non-canonical but equal tag array and re-encodes it canonically', async () => {
    const text = exportCedar([policy({ mode: 'deny', tags: ['a', 'b'] })]).text;
    const spaced = text.replace(
      /@noblecloak_tags\("[^\n]*"\)/,
      '@noblecloak_tags("[\\"a\\", \\"b\\"]")'
    );
    expect(spaced).not.toBe(text);
    const imported = await importCedar(spaced, { cedar });
    expect(imported.unsupported).toEqual([]);
    const [decoded] = imported.policies.map(asExportable);
    expect(decoded?.config).toEqual({ mode: 'deny', tags: ['a', 'b'] });
    expect(exportCedar(imported.policies.map(asExportable)).text).toContain(
      '@noblecloak_tags("[\\"a\\",\\"b\\"]")'
    );
  });
});
