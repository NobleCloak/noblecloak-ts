import { describe, expect, it } from 'vitest';

import { zonedTime } from './SpendingUsage.js';

/** The whitespace ICU writes between the parts differs between its versions. */
const plain = (text: string): string => text.replace(/\s/g, ' ');

describe('when a spending limit resets', () => {
  it.each([
    ['America/New_York', 'December 28 at 12:00 AM'],
    ['Asia/Tokyo', 'December 28 at 2:00 PM'],
  ])('is said by the clock of %s', (zone, said) => {
    expect(plain(zonedTime('2026-12-28T05:00:00Z', zone))).toBe(said);
  });

  it('shows the instant as sent where it or the zone cannot be read', () => {
    expect(zonedTime('soon', 'UTC')).toBe('soon');
    expect(zonedTime('2026-12-28T05:00:00Z', 'Mars/Olympus')).toBe('2026-12-28T05:00:00Z');
  });
});
