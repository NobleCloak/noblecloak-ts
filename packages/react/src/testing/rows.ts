/**
 * Finds the card of an approval. A card names the request in words and carries no id, so it is found by its place:
 * the cards of a tab are in the order of the list the controller holds. Not part of the published package.
 */
import { waitFor } from '@testing-library/react';

import type { ApprovalSummary } from '../approvals-types.js';

/** The cards of the tab shown, in order. */
function cards(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="article"]')];
}

/**
 * The card of the approval `id` in the tab shown, once it is on the page. `listed` reads the list the tab shows
 * (`controller.approvals`, `controller.others.approvals`, `controller.recent.approvals`) at the time of each try.
 */
export function findCardById(
  listed: () => readonly ApprovalSummary[] | undefined,
  id: string
): Promise<HTMLElement> {
  return waitFor(() => {
    const index = (listed() ?? []).findIndex((approval) => approval.id === id);
    const card = index === -1 ? undefined : cards()[index];
    if (card === undefined) throw new Error(`no card for approval ${id}`);
    return card;
  });
}

/** Whether the approval `id` has a card in the tab shown now. */
export function hasCard(listed: readonly ApprovalSummary[] | undefined, id: string): boolean {
  const index = (listed ?? []).findIndex((approval) => approval.id === id);
  return index !== -1 && cards()[index] !== undefined;
}
