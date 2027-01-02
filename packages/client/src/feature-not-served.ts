/**
 * Thrown, before any request is sent, when a call uses a member that only a deployment listing `feature` in
 * its capabilities accepts (contract rev 21: `approvals.tags`; rev 22: `approvals.opener_view`; rev 23:
 * `policies.self_tightening`, `policies.availability`, `policies.call_limits` and `policies.spending_limits`; rev 24:
 * `approvals.undo_of`). Sending
 * it anyway would be refused by a deployment with closed request schemas, or ignored by an older one; the client says
 * so up front and names the feature. `getPolicySpending` throws it too, since a deployment without the feature serves
 * no such route.
 */
export class FeatureNotServedError extends Error {
  override readonly name = 'FeatureNotServedError';
  readonly feature: string;

  constructor(feature: string) {
    super(`the deployment does not list the capability feature "${feature}"`);
    this.feature = feature;
  }
}
