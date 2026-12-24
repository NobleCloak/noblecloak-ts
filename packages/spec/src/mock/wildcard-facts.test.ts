import { describe, expect, it } from 'vitest';

import { AMBIGUOUS, conditionTruth, readFact, readFacts } from './rules.js';

const read = (type: 'count' | 'number', path: string, args: unknown) =>
  readFact(args, { path, type })?.value;

describe('a [*] path over what it does not expect (rev 22)', () => {
  it('is ambiguous when a value on the way is there and is not what the path goes through', () => {
    expect(read('count', '.a[*].b[*]', { a: [{ b: [1, 2] }, { b: 'x' }] })).toBe(AMBIGUOUS);
    expect(read('count', '.a[*]', { a: 'x' })).toBe(AMBIGUOUS);
    expect(read('number', '.a[*].b.n', { a: [{ b: 'x' }, { b: { n: 5 } }] })).toBe(AMBIGUOUS);
    expect(read('number', '.a[*].b[0]', { a: [{ b: { n: 1 } }, { b: [5] }] })).toBe(AMBIGUOUS);
  });

  it('is ambiguous when the one value selected has another type', () => {
    expect(read('number', '.a[*].n', { a: [{ n: '5' }] })).toBe(AMBIGUOUS);
  });

  it('takes a missing member and a null as absent', () => {
    expect(read('number', '.a[*].n', { a: [{ m: 1 }, null, { n: 5 }] })).toBe(5);
    expect(read('number', '.a[*].n', { a: [{ n: null }] })).toBeUndefined();
    expect(read('count', '.a[*]', { a: [] })).toBeUndefined();
  });

  it('then cannot be told under exists', () => {
    const facts = readFacts({ a: [{ n: '5' }] }, { f: { path: '.a[*].n', type: 'number' } });
    expect(conditionTruth({ fact: 'f', op: 'exists' }, facts)).toBe('unevaluable');
  });
});
