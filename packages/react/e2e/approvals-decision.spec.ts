/**
 * Issues 33 and 34 in a real browser, on the built `dist/`: the decision stays on screen under a call far taller
 * than the viewport, and the confirm step is a modal dialog (focus held inside, Escape cancels, the page behind
 * unreachable) that names what is being approved. jsdom has no layout and no native `<dialog>`, so these are the
 * checks that a layout or focus claim rests on.
 *
 * The decision is on the request's summary card (Waiting for me). A call too long to show whole as fields is cut,
 * and the card's "Read full message to approve" shows the full call in place; Approve and Deny come with it.
 *
 * `NC_SHOTS_DIR=<dir>` also saves the screenshots the pull request shows.
 */
import { join } from 'node:path';

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { iso } from '../src/testing/isolates.js';

import { injectStylesheet, mount, openHostPage } from './harness.js';

const SHOTS = process.env.NC_SHOTS_DIR;

async function open(
  page: Page,
  module: 'approvals-decide' | 'approvals-proposal' | 'approvals-withdraw'
): Promise<void> {
  await page.setViewportSize({ width: 1100, height: 700 });
  await openHostPage(page, false);
  await injectStylesheet(page, '/react/styles.css');
  await mount(page, { module });
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS !== undefined) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const inViewport = (page: Page, selector: string): Promise<boolean> =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const box = element.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= window.innerHeight;
    });

/** The first card, the one the fixture's read is for. */
const firstCard = (page: Page): Locator => page.locator('#nc-mount .nc-approval-card').first();

/**
 * Shows the first card's full call ("Read full message to approve"), which brings its Approve and Deny, and returns
 * Approve.
 */
async function readFull(page: Page): Promise<Locator> {
  const card = firstCard(page);
  const approve = card.getByRole('button', { name: 'Approve', exact: true });
  // Cut: no decision is offered on a call the person has not seen whole.
  await expect(approve).toHaveCount(0);
  const read = card.getByRole('button', { name: 'Read full message to approve' });
  // The person brings the button into view (the host page's own content is above the module), then presses it.
  await read.scrollIntoViewIfNeeded();
  await read.click();
  await expect(approve).toBeEnabled();
  return approve;
}

test('Approve and Deny are on screen, unscrolled, under a call taller than the viewport', async ({
  page,
}) => {
  await open(page, 'approvals-decide');
  // The card at the top of the view: its sentence, fields and "Read full message to approve" are all on screen.
  await firstCard(page).evaluate((card) => {
    card.scrollIntoView({ block: 'start' });
  });
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  const approve = await readFull(page);
  const deny = firstCard(page).getByRole('button', { name: 'Deny', exact: true });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(height).toBeGreaterThan(1500);
  // Showing the full call does not move the page: the decision is on screen where the person already is, and the
  // card's sentence above the call stays in view.
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await expect(firstCard(page).getByRole('heading', { level: 3 })).toBeInViewport();
  for (const control of [approve, deny]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  expect(await inViewport(page, '.nc-actions')).toBe(true);
  await shot(page, 'v2-after-detail-long-call-top');

  // Still there at the other end, and in the middle of the call.
  await page.mouse.wheel(0, 700);
  await expect(approve).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect(approve).toBeInViewport({ ratio: 1 });
});

test('Approve at the admin level opens a modal that names the request and holds focus', async ({
  page,
}) => {
  await open(page, 'approvals-decide');
  const approve = await readFull(page);
  await approve.click();

  const dialog = page.getByRole('dialog', { name: 'Approve this request?' });
  await expect(dialog).toBeVisible();
  // The asker is the verified requester; the caller's agent hint is never named as the asker.
  await expect(dialog).toContainText(
    `You are about to approve this request: “${iso(`${iso('Planes CRM')} wants to ${iso('issue refund')} using ${iso('billing')}`)}”.`
  );
  await expect(dialog).not.toContainText('Trusted Finance Agent');
  // ...and the exact reference, so the sentence cannot be the only thing the approver reads.
  await expect(dialog).toContainText(
    `Exact reference: ${iso('ext:billing:issue_refund')}. This request`
  );
  await expect(dialog).toContainText('This request has the admin level.');
  // The first focus lands on the safe choice.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // The dialog sits in the middle of the viewport (the page's own rules do not move it).
  const box = await dialog.boundingBox();
  const view = page.viewportSize();
  expect(box).not.toBeNull();
  expect(view).not.toBeNull();
  if (box !== null && view !== null) {
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(3);
    expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(3);
  }
  await shot(page, 'v2-after-confirm-modal');

  // Tab and Shift+Tab never reach the page behind: focus is in the dialog, or has left the document for the
  // browser's own controls (the document body), which a native modal allows.
  const inside = (): Promise<boolean> =>
    page.evaluate(
      () =>
        document.activeElement === document.body ||
        document.activeElement?.closest('dialog') != null
    );
  for (let press = 0; press < 5; press += 1) {
    await page.keyboard.press('Tab');
    expect(await inside()).toBe(true);
  }
  for (let press = 0; press < 5; press += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside()).toBe(true);
  }

  // The page behind does not take a click.
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();

  // Escape cancels, nothing is decided, and focus is back on Approve.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(approve).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Cancel closes the modal and returns focus to Approve', async ({ page }) => {
  await open(page, 'approvals-decide');
  const approve = await readFull(page);
  await approve.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(approve).toBeFocused();
});

test('after the withdrawal is confirmed, the card keeps the focus while it is out', async ({
  page,
}) => {
  await open(page, 'approvals-withdraw');
  await page.getByRole('button', { name: /^Waiting on others/ }).click();
  await firstCard(page).getByRole('button', { name: 'Withdraw' }).click();
  await page.getByRole('button', { name: 'Withdraw request' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(firstCard(page).getByRole('heading', { level: 3 })).toBeFocused();
});

test('a setup proposal reads as one, its full call is shown in place, and the decision is reachable', async ({
  page,
}) => {
  await open(page, 'approvals-proposal');
  const cards = page.locator('#nc-mount .nc-approval-card');
  await expect(cards).toHaveCount(2);
  const proposal = cards.first();
  // The card's heading is the sentence: a policy setup from the requester, by name.
  await expect(proposal.getByRole('heading', { level: 3 })).toContainText(
    `Policy setup from ${iso('Planes CRM')}`
  );
  await expect(cards.nth(1).getByRole('heading', { level: 3 })).toContainText(
    `${iso('Planes CRM')} wants to ${iso('issue refund')} using ${iso('billing')}`
  );
  // The exact reference is on the card; no id and no digest is (they are behind "Show the raw approval").
  await expect(cards.nth(1)).toContainText('ext:billing:issue_refund');
  await expect(proposal).not.toContainText(/Digest|apr_1/);
  await expect(cards.nth(1)).not.toContainText(/Digest|sp_7d1e|apr_2/);
  await shot(page, 'v2-after-proposal');

  // The call is too long for fields: the card shows the full call in place, and the decision comes with it.
  await proposal.getByRole('button', { name: 'Read full message to approve' }).click();
  await expect(proposal.locator('.nc-card-full pre')).toBeVisible();
  await expect(proposal.locator('.nc-card-full')).toContainText('mcp:planes/main/tool_2');
  const approve = proposal.getByRole('button', { name: 'Approve', exact: true });
  await expect(approve).toBeEnabled();
  await expect(approve).toBeInViewport({ ratio: 1 });

  // The proposal's summary reads as one under "Show details", and the decision is still on screen.
  await proposal.getByRole('button', { name: 'Show details' }).click();
  await expect(proposal.locator('.nc-proposal')).toBeVisible();
  await expect(approve).toBeInViewport({ ratio: 1 });
  // The raw approval, with its ids, is one more step down.
  await expect(proposal).not.toContainText('apr_1', { useInnerText: true });
  await proposal.getByText('Show the raw approval').click();
  await expect(proposal).toContainText('apr_1', { useInnerText: true });
});
