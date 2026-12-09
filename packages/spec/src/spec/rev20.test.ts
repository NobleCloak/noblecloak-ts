/**
 * What rev 20 of the document says, as assertions: the optional `Problem.approval_id`, the feature
 * `continuations.conflict_approval_id`, and the texts that state when the member is set, when it is absent, and what a
 * batch does with elements that offer different continuations.
 */
import { describe, expect, it } from 'vitest';

import { FEATURES } from './families.js';
import { loadSpec } from './load.js';
import type { JsonObject } from './load.js';
import { PUBLIC_SOURCE } from './paths.js';
import { obj, str } from './testing.js';

const doc = loadSpec(PUBLIC_SOURCE());
const schemas = (doc.components as JsonObject).schemas as Record<string, JsonObject>;
const responses = (doc.components as JsonObject).responses as Record<string, JsonObject>;
const flat = (text: unknown): string => str(text as never).replace(/\s+/g, ' ');
const paths = doc.paths as Record<string, Record<string, JsonObject>>;

describe('Problem.approval_id (rev 20)', () => {
  const member = (obj(schemas.Problem, 'Problem').properties as Record<string, JsonObject>)
    .approval_id;

  it('is an optional non-empty string', () => {
    expect(member).toMatchObject({ type: 'string', minLength: 1 });
    expect(schemas.Problem?.required as string[]).not.toContain('approval_id');
  });

  it('says where it is set, who reads it, and when it is absent', () => {
    const text = flat(member?.description);
    expect(text).toContain('only on `continuation_conflict`');
    expect(text).toContain('`continuations.conflict_approval_id`');
    expect(text).toContain('Who sees an approval');
    expect(text).toContain('Absent for a conflict between two elements of one batch');
    expect(text).toContain('no longer found');
    expect(text).toContain('not replaced');
  });
});

describe('the feature continuations.conflict_approval_id (rev 20)', () => {
  it('is a feature a scenario may require', () => {
    expect(FEATURES).toContain('continuations.conflict_approval_id');
  });

  it('is named in Capabilities.features, and a deployment without it never sets the member', () => {
    const properties = obj(schemas.Capabilities, 'Capabilities').properties as Record<
      string,
      JsonObject
    >;
    const text = flat(obj(properties.features, 'Capabilities.features').description);
    expect(text).toContain('`continuations.conflict_approval_id`');
    expect(text).toContain('a deployment that does not list it never sets the member');
  });
});

describe('the conflict texts (rev 20)', () => {
  it('state the member on the decide route, the batch rule and both conflict responses', () => {
    const decide = flat(paths['/v1/decisions']?.post?.description);
    expect(decide).toContain(
      'a `continuation_conflict` with the open obligation carries `approval_id`'
    );
    const batch = flat(paths['/v1/decisions/batch']?.post?.description);
    expect(batch).toContain('is refused whole as well, with 409 `continuation_conflict`');
    expect(batch).toContain('Nothing is stored, so that 409 carries no `approval_id`');
    expect(batch).toContain('a batch refused for a continuation conflict stores nothing');
    expect(batch).toContain(
      'one that disagrees with an earlier element is refused without an `approval_id`, even if it would also conflict with a stored obligation'
    );
    const conflict = flat(responses.ConflictContinuation?.description);
    expect(conflict).toContain('the stored continuation stays the approval');
    expect(conflict).toContain('or to the run `actor.run_id` selects, never to a session');
    expect(flat(responses.ConflictCreateApproval?.description)).toContain(
      '`continuation_conflict`; rev 20, with `approval_id`'
    );
  });
});
