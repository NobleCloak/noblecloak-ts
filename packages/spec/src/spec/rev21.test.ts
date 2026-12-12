/**
 * What rev 21 of the document says, as assertions. Approval tags (`approvals.tags`): the schema `ApprovalTags`, the
 * member on an approval and on each input that takes one, the `tag` filter of the list and the stream, and the texts
 * that state the merge, the join, identity, the filter and a deployment without the feature.
 */
import { describe, expect, it } from 'vitest';

import { FEATURES } from './families.js';
import { loadSpec } from './load.js';
import type { JsonObject } from './load.js';
import { PUBLIC_SOURCE } from './paths.js';
import { obj, str } from './testing.js';

const doc = loadSpec(PUBLIC_SOURCE());
const components = doc.components as JsonObject;
const schemas = components.schemas as Record<string, JsonObject>;
const parameters = components.parameters as Record<string, JsonObject>;
const flat = (text: unknown): string => str(text as never).replace(/\s+/g, ' ');
const paths = doc.paths as Record<string, Record<string, JsonObject>>;
const propertiesOf = (name: string): Record<string, JsonObject> =>
  obj(schemas[name], name).properties as Record<string, JsonObject>;

/** The parameters of an operation, each `$ref` read from `components/parameters`. */
const parametersOf = (operation: JsonObject | undefined): JsonObject[] =>
  ((operation?.parameters ?? []) as JsonObject[]).map((p) =>
    typeof p.$ref === 'string'
      ? obj(parameters[p.$ref.replace('#/components/parameters/', '')], p.$ref)
      : p
  );

describe('ApprovalTags (rev 21)', () => {
  it('is an array of at most 8 tags, each in the tag format', () => {
    const tags = obj(schemas.ApprovalTags, 'ApprovalTags');
    expect(tags.type).toBe('array');
    expect(tags.maxItems).toBe(8);
    expect(obj(tags.items, 'ApprovalTags.items')).toMatchObject({
      type: 'string',
      pattern: '^[a-z0-9][a-z0-9_-]{0,39}$',
    });
  });

  it('is the type of Approval.tags, which is optional (a rev 20 deployment omits it)', () => {
    expect(propertiesOf('Approval').tags?.$ref).toBe('#/components/schemas/ApprovalTags');
    expect(schemas.Approval?.required as string[]).not.toContain('tags');
  });

  it('is taken by the inputs: createApproval, a decision, a tool_invocation config and a rule', () => {
    for (const name of [
      'CreateApprovalRequest',
      'DecisionRequest',
      'ToolInvocationConfig',
      'PolicyRule',
    ]) {
      expect(propertiesOf(name).tags?.$ref, name).toBe('#/components/schemas/ApprovalTags');
      expect((schemas[name]?.required ?? []) as string[], name).not.toContain('tags');
    }
  });

  it('is not taken by the other policy configs, which stay closed', () => {
    for (const name of ['ApprovalRoutingConfig', 'SpendingConfig', 'DuplicateRequestsConfig']) {
      expect(propertiesOf(name).tags, name).toBeUndefined();
      expect(schemas[name]?.additionalProperties, name).toBe(false);
    }
  });
});

describe('the tag filter (rev 21)', () => {
  it('is a query parameter named tag on the list and on the stream', () => {
    const tag = obj(parameters.ApprovalTag, 'ApprovalTag');
    expect(tag).toMatchObject({ name: 'tag', in: 'query' });
    expect(obj(tag.schema, 'ApprovalTag.schema').type).toBe('string');
    for (const [path, method] of [
      ['/v1/approvals', 'get'],
      ['/v1/approvals/stream', 'get'],
    ] as const)
      expect(
        parametersOf(paths[path]?.[method]).map((p) => p.name),
        path
      ).toContain('tag');
  });

  it('says any-of, the bound, the 400s, AND with the other filters and the feature', () => {
    const text = flat(obj(parameters.ApprovalTag, 'ApprovalTag').description);
    expect(text).toContain('any of');
    expect(text).toContain('up to 8');
    expect(text).toContain('400 `invalid_request`');
    expect(text).toContain('`approvals.tags`');
  });

  it('says a repeated parameter is 400, a repeated value counts once and whitespace is out of the format', () => {
    const text = flat(obj(parameters.ApprovalTag, 'ApprovalTag').description);
    expect(text).toContain('a repeated parameter (`?tag=a&tag=b`');
    expect(text).toContain('A value named twice counts once (`tag=a,a` is `tag=a`)');
    expect(text).toContain('the cap counts distinct values');
    expect(text).toContain('(one with whitespace included)');
  });
});

describe('the feature approvals.tags (rev 21)', () => {
  it('is a feature a scenario may require', () => {
    expect(FEATURES).toContain('approvals.tags');
  });

  it('is named in Capabilities.features, with what a deployment without it does', () => {
    const text = flat(propertiesOf('Capabilities').features?.description);
    expect(text).toContain('Rev 21: `approvals.tags`');
    expect(text).toContain('rejects a `tags` member and the `tag` parameter with 400');
    expect(text).toContain('422 `unsupported_policy_form`');
  });
});

describe('the Approval tags text (rev 21)', () => {
  const info = flat((doc.info as JsonObject).description);

  it('is a section beside Who sees an approval', () => {
    expect(info).toContain('**Approval tags.**');
    expect(info.indexOf('**Approval tags.**')).toBeGreaterThan(
      info.indexOf('**Who sees an approval.**')
    );
  });

  it('states the format, the cap, the merge order and the over-cap rule', () => {
    expect(info).toContain('`^[a-z0-9][a-z0-9_-]{0,39}$`');
    expect(info).toContain('at most 8');
    expect(info).toContain(
      "walk `Approval.requirements` in order; within a requirement, walk its `policies` in order; for each policy take its config's `tags`, then the `tags` of its rule that matched (when one did); de-duplicate in first-seen order; then add the caller tags"
    );
    expect(info).toContain('the earliest 8 are kept, so policy tags win');
    expect(info).toContain('always an array');
    expect(info).toContain('never null');
  });

  it('states the join, the conflict, identity, the filter, invalid input and a deployment without the feature', () => {
    expect(info).toContain('emits `approval.updated` when the set changed');
    expect(info).toContain('409 `continuation_conflict` merges nothing');
    expect(info).toContain('Tags are never removed');
    expect(info).toContain(
      'not part of the call identity, the digest, the continuation, the Resumption or a record'
    );
    expect(info).toContain('`tag=<t>[,<t>…]`');
    expect(info).toContain('`detail` names the member');
    expect(info).toContain('`context.noblecloak.tags`');
    expect(info).toContain('A deployment that does not list `approvals.tags`');
  });

  it('says where policy tags are taken, and what a deployment without policy composition does', () => {
    const sentence =
      'Policy tags are taken where `policy_forms` lists `tags` (a deployment that composes `tool_invocation` policies); a deployment that lists `approvals.tags` but does not compose policies refuses the member 422 `unsupported_policy_form`, as it refuses `rules`.';
    expect(info).toContain(sentence);
    expect(flat(propertiesOf('Capabilities').features?.description)).toContain(sentence);
  });

  it('grows the tags of an approved approval not yet consumed on a join', () => {
    const sentence =
      'including an `approved` approval not yet consumed: its tags, unlike its requirements, still grow, and `approval.updated` is emitted when they change';
    expect(info).toContain(sentence);
    expect(flat(propertiesOf('Approval').requirements?.description)).toContain(sentence);
  });

  it('is what the members point at', () => {
    for (const name of ['Approval', 'CreateApprovalRequest', 'DecisionRequest']) {
      expect(flat(propertiesOf(name).tags?.description), name).toContain('Approval tags');
    }
    expect(flat(propertiesOf('ToolInvocationConfig').tags?.description)).toContain('Approval tags');
    expect(flat(propertiesOf('PolicyRule').tags?.description)).toContain('Approval tags');
    expect(flat(propertiesOf('AuthzenEvaluationRequest').context?.description)).toContain(
      '`noblecloak.tags`'
    );
  });

  it('adds the tags of a join to the Joining paragraph of requirements', () => {
    const text = flat(propertiesOf('Approval').requirements?.description);
    expect(text).toContain('Rev 21: a join also adds its caller tags');
  });
});

describe('created_by=owned (rev 21)', () => {
  const createdBy = obj(parameters.CreatedBy, 'CreatedBy');

  it('takes me and owned', () => {
    expect(obj(createdBy.schema, 'CreatedBy.schema').enum).toEqual(['me', 'owned']);
  });

  it('says what owned returns, who may ask, and what a deployment without the feature does', () => {
    const text = flat(createdBy.description);
    expect(text).toContain(
      "`owned` returns the caller's own approvals and those created by a service principal whose creator is the caller, a revoked or expired service principal included"
    );
    expect(text).toContain(
      'Only a user principal may ask for `owned`: a service or agent principal gets 400 `invalid_request`'
    );
    expect(text).toContain('`approvals.created_by_owned`');
    expect(text).toContain(
      'A deployment that does not list the feature answers `owned` 400 `invalid_request`'
    );
  });

  it('is the parameter of the list and of the stream', () => {
    for (const path of ['/v1/approvals', '/v1/approvals/stream'] as const)
      expect(
        parametersOf(paths[path]?.get).map((p) => p.name),
        path
      ).toContain('created_by');
  });
});

describe('the feature approvals.created_by_owned (rev 21)', () => {
  it('is a feature a scenario may require', () => {
    expect(FEATURES).toContain('approvals.created_by_owned');
  });

  it('is named in Capabilities.features, with what a deployment without it does', () => {
    const text = flat(propertiesOf('Capabilities').features?.description);
    expect(text).toContain('Rev 21: `approvals.created_by_owned`');
    expect(text).toContain(
      'A deployment that does not list it answers `created_by=owned` 400 `invalid_request`'
    );
    expect(text).toContain('never for `continuation`');
  });
});

describe('owner visibility (rev 21)', () => {
  const info = flat((doc.info as JsonObject).description);
  const OWNER =
    'the user who created the service principal that created an approval (its owner) is treated as its creator';

  it('defines the owner and what it reads as the creator, and not the continuation', () => {
    expect(info).toContain('**Who is named on an approval.**');
    expect(info).toContain(OWNER);
    expect(info).toContain(
      'for `waiting_on`, which it reads in the user-creator shape (the count and up to five named principals), for the arguments rule and for `on_deny`'
    );
    expect(info).toContain(
      "It is never treated as the creator for `continuation`, which stays the service principal's alone"
    );
  });

  it('says who has no owner, and that an owner is of the same organisation', () => {
    expect(info).toContain(
      'An owner is a user principal of the same organisation as the service principal.'
    );
    expect(info).toContain(
      "A service principal no user created (one created by the deployment's staff, or by another service principal) has no owner, and neither does one whose creating user has been removed from the organisation, from that removal on."
    );
  });

  it('applies the owner to the arguments rule', () => {
    expect(info).toContain(
      'Rev 21: where the deployment lists `approvals.created_by_owned`, the owner of an approval is treated as its creator for this rule and for `arguments_state`'
    );
  });

  it("keeps the continuation the creating principal's, and names the owner of a revoked principal", () => {
    expect(info).toContain(
      'every other reader, the owner of a service principal included (rev 21; see Who is named on an approval), sees `continuation_kind` and no `continuation`'
    );
    expect(info).toContain(
      'the user who created the revoked principal finds them with `created_by=owned`, a filter over what that user already reads and not a grant of visibility'
    );
    expect(info).toContain(
      "A user principal already reads every approval of its organisation, the revoked principal's included"
    );
  });

  it('is said on waiting_on and on_deny', () => {
    const approval = propertiesOf('Approval');
    expect(flat(approval.waiting_on?.description)).toContain(
      'Rev 21: where `approvals.created_by_owned` is listed, the owner of an approval created by a service principal reads it as the creator, with `principals`'
    );
    expect(flat(approval.on_deny?.description)).toContain(
      'Rev 21: where `approvals.created_by_owned` is listed, the owner of an approval created by a service principal reads it too'
    );
  });
});

describe('the owner counts as the requester for every self-approval rule (rev 21)', () => {
  const info = flat((doc.info as JsonObject).description);

  it('is in Who may resolve, with break-glass and the cost of an owner who is the only approver', () => {
    expect(info).toContain(
      'counts as the requester for this rule and for every other self-approval rule (`exclude: requester`, `Capabilities.self_approval_from_approver_surface`, and who `waiting_on` names)'
    );
    expect(info).toContain('including as an organisation administrator under break-glass');
    const carveOut =
      '403 `not_eligible`, save from the approver surface where `self_approval_from_approver_surface` is `true`';
    // The creator's sentence and the owner's carry the same approver-surface exception.
    expect(info).toContain(`is never eligible to resolve it: ${carveOut}`);
    expect(info).toContain(
      `to resolve that principal's approvals, ${carveOut}, as for the creator`
    );
    expect(info).toContain(
      'An owner who is the only principal otherwise eligible therefore cannot resolve the approval'
    );
    expect(info).toContain(
      'A deployment that does not list the feature counts only the creating principal.'
    );
  });

  it('is in the owner-visibility text and the eligibility of the arguments rule', () => {
    expect(info).toContain('For every self-approval rule the owner counts as the requester');
    expect(info).toContain('nor its owner, where `approvals.created_by_owned` is listed');
  });

  it('is on exclude, on the requirements text, on waiting_on and on the approver-surface setting', () => {
    expect(flat(propertiesOf('ToolInvocationConfig').exclude?.description)).toContain(
      '`requester` also holds the owner of a creating service principal'
    );
    expect(flat(propertiesOf('Approval').requirements?.description)).toContain(
      'nor by the owner of a creating service principal'
    );
    expect(flat(propertiesOf('Approval').waiting_on?.description)).toContain(
      'The owner counts as the requester, so it is never one of the principals counted or named'
    );
    expect(
      flat(propertiesOf('Capabilities').self_approval_from_approver_surface?.description)
    ).toContain(
      'the owner of a creating service principal (the user who created it) is that person'
    );
    expect(flat(propertiesOf('Capabilities').features?.description)).toContain(
      'counts that user as the requester for every self-approval rule'
    );
  });
});

describe('names on an approval (rev 21, no feature flag)', () => {
  it('NamedPolicyRef.name is optional and never empty, and the bare PolicyRef has none', () => {
    expect(propertiesOf('PolicyRef').name).toBeUndefined();
    const name = propertiesOf('NamedPolicyRef').name;
    expect(name?.type).toBe('string');
    expect(name?.minLength).toBe(1);
    expect(schemas.NamedPolicyRef?.required as string[]).toEqual(['id', 'version']);
  });

  it('NamedPolicyRef is used on Approval.policy and requirement policies only', () => {
    const named = '#/components/schemas/NamedPolicyRef';
    expect(propertiesOf('Approval').policy?.$ref).toBe(named);
    const policies = obj(propertiesOf('ApprovalRequirement').policies, 'policies');
    expect(obj(policies.items, 'policies.items').$ref).toBe(named);
    for (const [name, schema] of Object.entries(schemas)) {
      if (name === 'Approval' || name === 'ApprovalRequirement') continue;
      expect(JSON.stringify(schema), name).not.toContain(named);
    }
  });

  it('NamedPrincipalRef.email is optional and an email address', () => {
    const email = propertiesOf('NamedPrincipalRef').email;
    expect(email?.type).toBe('string');
    expect(email?.format).toBe('email');
    expect(schemas.NamedPrincipalRef?.required as string[]).not.toContain('email');
  });

  it('PrincipalRef, which records and the Resumption use, has no email', () => {
    expect(propertiesOf('PrincipalRef').email).toBeUndefined();
  });

  it('Approval.tool_display_name is optional and never empty', () => {
    const name = propertiesOf('Approval').tool_display_name;
    expect(name?.type).toBe('string');
    expect(name?.minLength).toBe(1);
    expect(schemas.Approval?.required as string[]).not.toContain('tool_display_name');
  });

  it('DecisionPolicy keeps {id, version}: it has no name', () => {
    expect(propertiesOf('DecisionPolicy').name).toBeUndefined();
  });

  it('is stated in Who is named on an approval, with the reader rule and where names are not shown', () => {
    const info = flat((doc.info as JsonObject).description);
    expect(info).toContain(
      '`NamedPrincipalRef.email` (rev 21) is optional and is present only when the reader is a user principal of the same organisation and the named principal is a user'
    );
    expect(info).toContain(
      'never for a service, agent or guest reader and never for a named service principal'
    );
    expect(info).toContain('A client shows the name, then the email, then a generic word.');
    expect(info).toContain(
      '`DecisionPolicy`, a record and the signed Resumption keep `{id, version}` (`PolicyRef`) and carry no policy name'
    );
    expect(info).toContain('and the name is dropped on store: a record keeps `{id, version}`');
    expect(info).toContain(
      "`Approval.tool_display_name` is the catalog's display name for the tool"
    );
  });
});
