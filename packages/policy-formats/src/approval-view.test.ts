/**
 * Contract rev 22 `approval_view` in Cedar and AGT: it rides verbatim in `@noblecloak_approval_view` (a JCS object),
 * so an import restores the exact policy. No Cedar engine applies it, so every export reports it lossy. A view
 * outside the contract's shape is unsupported at its path.
 */
import { describe, expect, it } from 'vitest';

import { exportAgt } from './agt/export.js';
import { canonicalPolicy } from './canonical.js';
import { exportCedar } from './export.js';
import { asExportable, cedar } from './fixtures.test-support.js';
import { importAgt, importCedar } from './import.js';
import type { ExportablePolicy, ToolInvocationConfig } from './types.js';

function policy(config: ToolInvocationConfig): ExportablePolicy {
  return {
    id: 'p',
    kind: 'tool_invocation',
    subjects: [{ type: 'organization' }],
    targets: { tools: ['t1'] },
    config,
  };
}

const viewed = policy({
  mode: 'ask',
  approval_view: {
    default: 'redact',
    fields: [
      { path: '.amount', level: 'show' },
      {
        path: '.lines[*].card',
        level: 'mask',
        mask: { builtin: 'card_last4' },
        description: 'Card',
      },
      { path: '.ref', level: 'mask', mask: { pattern: '^(.{3}).*$', replace: '$1' } },
      { path: '.key', level: 'withhold', description: 'API key' },
    ],
  },
});

describe('approval_view in Cedar and AGT', () => {
  it('round-trips exactly, in Cedar and in AGT', async () => {
    for (const back of [
      await importCedar(exportCedar([viewed]).text, { cedar }),
      await importAgt(exportAgt([viewed], []).text, { cedar }),
    ]) {
      expect(back.unsupported).toEqual([]);
      expect(back.conflicts).toEqual([]);
      const [first] = back.policies.map(asExportable);
      expect(first?.config).toEqual(viewed.config);
      expect(first && canonicalPolicy(first)).toBe(canonicalPolicy(viewed));
    }
  });

  it('is reported lossy by every export', () => {
    for (const out of [exportCedar([viewed]), exportAgt([viewed], [])])
      expect(out.lossy.map((entry) => entry.path)).toContain('/0/config/approval_view');
  });

  it('writes nothing for a policy without one', () => {
    expect(exportCedar([policy({ mode: 'ask' })]).text).not.toContain('noblecloak_approval_view');
  });

  it('refuses a view outside the contract at its path', () => {
    const paths = (view: unknown): string[] =>
      exportCedar([
        policy({ mode: 'ask', approval_view: view } as unknown as ToolInvocationConfig),
      ]).unsupported.map((entry) => entry.path);
    const field = (value: Record<string, unknown>): unknown => ({ fields: [value] });
    const at = (rest: string): string[] => [`/0/config/approval_view${rest}`];
    expect(paths([])).toEqual(at(''));
    expect(paths({ extra: 1 })).toEqual(at('/extra'));
    expect(paths({ default: 'mask' })).toEqual(at('/default'));
    expect(paths({ fields: {} })).toEqual(at('/fields'));
    expect(
      paths({
        fields: Array.from({ length: 65 }, (_, i) => ({ path: `.a${String(i)}`, level: 'show' })),
      })
    ).toEqual(at('/fields'));
    expect(paths(field({ path: 'a', level: 'show' }))).toEqual(at('/fields/0/path'));
    expect(
      paths({
        fields: [
          { path: '.a', level: 'show' },
          { path: '.a', level: 'show' },
        ],
      })
    ).toEqual(at('/fields/1/path'));
    expect(paths(field({ path: '.a', level: 'hide' }))).toEqual(at('/fields/0/level'));
    expect(paths(field({ path: '.a', level: 'mask' }))).toEqual(at('/fields/0/mask'));
    expect(paths(field({ path: '.a', level: 'show', mask: { builtin: 'redact' } }))).toEqual(
      at('/fields/0/mask')
    );
    expect(paths(field({ path: '.a', level: 'mask', mask: { pattern: 'x' } }))).toEqual(
      at('/fields/0/mask')
    );
    expect(paths(field({ path: '.a', level: 'withhold', description: 'd'.repeat(201) }))).toEqual(
      at('/fields/0/description')
    );
  });
});
