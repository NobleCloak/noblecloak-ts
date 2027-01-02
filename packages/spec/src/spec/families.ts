/**
 * Capability families: the groups of routes a deployment may or may not serve, and how a deployment
 * advertises them on `GET /v1/capabilities`.
 *
 * `approvals` is advertised iff `resolutions` is non-empty. Every other family is advertised iff its
 * name appears in `features`. What a deployment cannot opt out of (the floor) has no family:
 * capabilities, decisions, records (create, list, get), tools, AuthZEN, the well-known documents and
 * every authentication negative.
 */

export const FAMILIES = [
  'approvals',
  'runs',
  'webhooks',
  'origins',
  'policies',
  'agents',
  'principals',
  'connections',
  'records.checkpoints',
  'records.chain',
  'evidence',
] as const;

export type Family = (typeof FAMILIES)[number];

export const isFamily = (value: unknown): value is Family =>
  typeof value === 'string' && (FAMILIES as readonly string[]).includes(value);

/**
 * The features a scenario may require (`Scenario.features`): names in `Capabilities.features` that are not
 * families. A feature is advertised iff its name appears in `features`. Closed, so a misspelt name fails
 * like an unknown family instead of being skipped as a feature the deployment lacks.
 */
export const FEATURES = [
  'policies.author',
  'policies.publish',
  'policies.import_export',
  // Rev 11: retiring a policy and discarding its draft (hosted only).
  'policies.retire',
  'records.verify',
  'evidence.export',
  'approvals.rejected_duplicate',
  // Rev 11: the OAuth authorize step of a connection (hosted only), and each user's own credential link (hosted only
  // until rev 23, either kind since).
  'connections.oauth',
  'connections.user_links',
  // Rev 11: the deployment composes tool_invocation policies tightest-wins (either kind).
  'policies.tightest_wins',
  // Rev 15: the single read of a pending approval lists what the reader may do (either kind).
  'approvals.available_actions',
  // Rev 16: the facts of a call read through a tool's fact bindings, policy rules over them, and the
  // requirements of an approval with the approvers who may meet each.
  'tools.facts',
  'policies.rules',
  'approvals.requirements',
  // Rev 19: a requirement met by N distinct approvers (`approvals_needed`).
  'approvals.quorum',
  // Rev 20: a `continuation_conflict` names the open approval whose continuation differs (`approval_id`).
  'continuations.conflict_approval_id',
  // Rev 21: approvals carry tags (caller and policy, merged) and lists and the stream filter by them.
  'approvals.tags',
  // Rev 21: created_by=owned, and the creator of a service principal reads its approvals as their creator.
  'approvals.created_by_owned',
  // Rev 22: a policy says field by field what its approvals show of the arguments.
  'approvals.argument_views',
  // Rev 22: an opener applies the view itself, and names the policies that asked.
  'approvals.opener_view',
  // Rev 22: `[*]` in a fact path.
  'tools.facts_wildcard',
  // Rev 23: a final approval keeps the arguments it showed.
  'approvals.arguments_kept',
  // Rev 23: a person writes policies that only tighten what their own calls get.
  'policies.self_tightening',
  // Rev 23: policies of kind `availability`, which say who may connect or attach.
  'policies.availability',
  // Rev 23: policies of kind `call_limit`, which say how often a caller may call.
  'policies.call_limits',
  // Rev 23: policies of kind `spending`, which say how much may be spent, and the `spend` of a tool.
  'policies.spending_limits',
  // Rev 23: the tools a deployment provides itself, listed with `include=built_in`.
  'tools.built_in',
  // Rev 24: an approval names the call it undoes (`undo_of`).
  'approvals.undo_of',
] as const;

export type Feature = (typeof FEATURES)[number];

export const isFeature = (value: unknown): value is Feature =>
  typeof value === 'string' && (FEATURES as readonly string[]).includes(value);

/** The `x-noblecloak-feature` extension of an operation: the feature that serves it, when it has one. */
export const featureOf = (operation: Record<string, unknown>): Feature | undefined => {
  const value = operation['x-noblecloak-feature'];
  return isFeature(value) ? value : undefined;
};

/**
 * Names `nc-mock --advertise` accepts besides the families: the floor, which is always served, so
 * naming it changes nothing.
 */
export const FLOOR_NAMES = ['capabilities', 'decisions', 'records', 'tools', 'authzen'] as const;

/** The part of the capabilities answer that says which families are served. */
export interface CapabilityAdvert {
  readonly resolutions: readonly string[];
  readonly features: readonly string[];
}

/** The families a capabilities answer advertises. */
export function advertisedFamilies(capabilities: CapabilityAdvert): ReadonlySet<Family> {
  const out = new Set<Family>();
  if (capabilities.resolutions.length > 0) out.add('approvals');
  for (const family of FAMILIES)
    if (family !== 'approvals' && capabilities.features.includes(family)) out.add(family);
  return out;
}

/** The `x-noblecloak-family` extension of an operation, when it is one of the families. */
export const familyOf = (operation: Record<string, unknown>): Family | undefined => {
  const value = operation['x-noblecloak-family'];
  return isFamily(value) ? value : undefined;
};
