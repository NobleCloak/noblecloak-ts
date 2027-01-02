// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { queueRows, renderController } from '../testing/component-harness.js';
import { fakeController } from '../testing/fake-controller.js';

afterEach(cleanup);

// The module's own rules, without the comments.
const css = readFileSync(join(import.meta.dirname, '../styles.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  ''
);

describe('the count on a tab', () => {
  it('is marked by classes that each have a rule with a gap, room inside and a shape', () => {
    renderController(
      fakeController({
        approvals: queueRows(2),
        others: {
          status: 'ready',
          approvals: queueRows(20),
          truncated: true,
          connection: 'live',
        },
      })
    );
    const tabs = [/^Waiting for me 2$/, /^Waiting on others 20\+$/].map((name) =>
      screen.getByRole('button', { name })
    );
    const classes = tabs.flatMap((tab) =>
      [...tab.querySelectorAll('[class]')].flatMap((part) => [...part.classList])
    );
    expect(classes.length).toBeGreaterThan(0);
    for (const name of new Set(classes)) {
      const rule = new RegExp(`\\.nc-root \\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
      expect(rule, name).toBeDefined();
      expect(rule, name).toContain('margin-inline-start:');
      expect(rule, name).toContain('padding:');
      expect(rule, name).toContain('border-radius:');
    }
  });

  it('has colours of its own on the chosen tab, and keeps its shape under forced colours', () => {
    expect(css).toMatch(
      /\.nc-root \[aria-pressed='true'\] \.nc-tab-count\s*\{[^}]*background: var\(--nc-i-accent-fg\);\s*color: var\(--nc-i-accent\);/
    );
    renderController(fakeController({ approvals: queueRows(2) }));
    const chosen = document.querySelectorAll(".nc-root [aria-pressed='true'] .nc-tab-count");
    expect([...chosen].map((count) => count.textContent)).toEqual(['2']);
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(forced).toMatch(
      /\.nc-root \.nc-tab-count,\s*\.nc-root \[aria-pressed='true'\] \.nc-tab-count\s*\{[^}]*border-color: currentColor;/
    );
  });
});
