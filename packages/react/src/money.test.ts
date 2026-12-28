import { describe, expect, it } from 'vitest';

import { currencyDecimals as contractDecimals } from '../../spec/src/spec/currency.js';
import { currencyDecimals, formatMoney, parseAmount } from './money.js';

describe('currencyDecimals', () => {
  it('gives every code the decimals the contract’s mock gives it', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of letters)
      for (const b of letters)
        for (const c of letters) {
          const code = `${a}${b}${c}`;
          expect(currencyDecimals(code), code).toBe(contractDecimals(code));
        }
  });
});

describe('an amount as typed', () => {
  it.each([
    ['5000', 'USD', 5000],
    ['12.50', 'USD', 12.5],
    ['0.001', 'KWD', 0.001],
    ['1000', 'JPY', 1000],
    ['1000000000000', 'USD', 1_000_000_000_000],
  ])('reads %s %s', (text, currency, amount) => {
    expect(parseAmount(text, currency)).toEqual({ ok: true, amount });
  });

  it.each([
    ['1,000', 'USD', 'format'],
    ['12,50', 'USD', 'format'],
    ['$5', 'USD', 'format'],
    ['5 000', 'USD', 'format'],
    [' 5', 'USD', 'format'],
    ['5 ', 'USD', 'format'],
    ['-5', 'USD', 'format'],
    ['+5', 'USD', 'format'],
    ['1e3', 'USD', 'format'],
    ['.5', 'USD', 'format'],
    ['5.', 'USD', 'format'],
    ['05', 'USD', 'format'],
    ['', 'USD', 'format'],
    ['10.50', 'JPY', 'decimals'],
    ['10.0', 'JPY', 'decimals'],
    ['1.234', 'USD', 'decimals'],
    ['0', 'USD', 'zero'],
    ['0.00', 'USD', 'zero'],
    ['1000000000001', 'USD', 'large'],
    // A number cannot hold these digits: it would be sent as 999999999999.9998.
    ['999999999999.9997', 'CLF', 'large'],
  ])('refuses %j %s', (text, currency, problem) => {
    expect(parseAmount(text, currency)).toEqual({ ok: false, problem });
  });
});

describe('formatMoney', () => {
  it('writes whole amounts without decimals and others with the currency’s', () => {
    expect(formatMoney(5000, 'USD')).toBe('$5,000');
    expect(formatMoney(12.5, 'USD')).toBe('$12.50');
    expect(formatMoney(1000, 'JPY')).toBe('¥1,000');
    expect(formatMoney(3, 'not a code')).toBe('3 not a code');
  });
});
