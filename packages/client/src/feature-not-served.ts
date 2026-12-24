/**
 * Thrown, before any request is sent, when a call uses a member that only a deployment listing `feature` in
 * its capabilities accepts (contract rev 21: `approvals.tags`; rev 22: `approvals.opener_view`). Sending it anyway
 * would be a 400 from a deployment with closed request schemas; the client says so up front and names the feature.
 */
export class FeatureNotServedError extends Error {
  override readonly name = 'FeatureNotServedError';
  readonly feature: string;

  constructor(feature: string) {
    super(`the deployment does not list the capability feature "${feature}"`);
    this.feature = feature;
  }
}
