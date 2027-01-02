/**
 * Every word the `<Approvals/>` component renders, with its English default. A host overrides any of
 * them through the `labels` prop. A value may hold `{name}` placeholders; the component fills them in.
 * Not words, and so not here: the month/day/hour layout of a timestamp (`Intl`, en-US, in UTC), and the
 * values the service sends (tool references, ids, states, resolutions, reasons).
 */
export const DEFAULT_LABELS = {
  // Queue
  queueHeading: 'Approval requests',
  queueLoading: 'Loading requests…',
  queueTruncated: 'Only the first requests are shown. More are waiting.',
  queueRetry: 'Try again',
  connectionConnecting: 'Connecting. The list may be out of date.',
  connectionLive: 'Live. New requests appear as they arrive.',
  connectionPolling: 'Checking for new requests every few seconds.',
  connectionOffline: 'Offline. The list may be out of date.',
  // A row says what is asked and by whom in one sentence. `{who}` is the requester the service verified, by the
  // name it gave; `{agent}` is the agent the caller named (a hint, never the asker); `{tool}` is the tool as the
  // service wrote it, with its source (`toolWithSource`). With no requester name the `Anon` form is used and the
  // id is in the detail.
  // The sentence a call reads as: the action and where it comes from (`humanizeTool`). `rowTitleTool*` is the form for
  // a tool that cannot be turned into words (quoted as written); `rowTitleToolAnon` is no longer used.
  rowTitleAction: '{who} wants to {action} using {source}',
  rowTitleActionNoSource: '{who} wants to {action}',
  whoSomeone: 'Someone',
  whoService: 'A service principal',
  rowTitleTool: '{who} wants to use {tool}',
  rowTitleToolAnon: 'A request to use {tool}',
  rowTitleProposal: 'Policy setup from {who}',
  rowTitleProposalAnon: 'A policy setup request',
  toolWithSource: '{tool} ({source})',
  rowToolUnknown: 'an unnamed tool',
  rowVia: 'via {agent}',
  rowOpen: 'Review and decide',
  rowLevel: 'Level: {level}',
  /** Not shown in a row since the row names the request in words; the digest is in the detail. Kept so a host's override still type-checks. */
  rowDigest: 'Digest {digest}',
  rowSending: 'Sending your decision…',
  /** Not shown in a row since the title names the asker; the requester is in the detail. Kept so a host's override still type-checks. */
  rowRequester: 'From {name}',
  rowSelect: 'Select: {tool}',
  rowDecidedBy: '{resolution} by {name}',
  rowDecidedNobody: '{resolution}',
  queueShowMore: 'Show more requests',
  /** Not shown since the three tabs (`tabMine`, `tabOthers`, `tabHistory`). Kept so a host's override still type-checks. */
  tabPending: 'Waiting for you',
  /** Not shown since the three tabs (`tabMine`, `tabOthers`, `tabHistory`). Kept so a host's override still type-checks. */
  tabRecent: 'Recently decided',
  // The three tabs of cards. A tab's count is the list's length; `More` when the list has more than its first page.
  tabMine: 'Waiting for me',
  tabOthers: 'Waiting on others',
  tabHistory: 'History',
  tabCount: '{count}',
  tabCountMore: '{count}+',
  othersHeading: 'Requests you made that are waiting on others',
  othersLoading: 'Loading your requests…',
  othersEmpty: 'None of your requests is waiting on anyone.',
  othersRetry: 'Try again',
  othersTruncated: 'Only your first requests are shown. More are waiting.',
  othersShowMore: 'Show more of your requests',
  // Taking back a request, on its card under Waiting on others. `{request}` is the card's title.
  withdraw: 'Withdraw',
  withdrawHeading: 'Withdraw this request?',
  withdrawQuestion: 'Do you want to withdraw “{request}”? Nobody will be asked any more.',
  withdrawConfirm: 'Withdraw request',
  withdrawCancel: 'Cancel',
  withdrawSending: 'Withdrawing your request…',
  resultWithdrawn: 'Withdrawn. Nobody is asked any more.',
  withdrawAnswered: '“{request}” was not withdrawn: someone has already answered it.',
  withdrawUsed: '“{request}” was not withdrawn: the approval has already been used.',
  withdrawExpired: '“{request}” was not withdrawn: it ran out of time.',
  withdrawForbidden: '“{request}” was not withdrawn: only the one who asked can withdraw it.',
  // How the call of an approved request went: on a History card, and after a yes. `followedOutcome` names which.
  callNotUsed: 'Approved, not used yet.',
  callMade: 'The call was made.',
  callSucceeded: 'The call was made and worked.',
  callFailed: 'The call was made and failed.',
  callUnknown: 'The call was made. It is not known whether it worked.',
  followedOutcome: '“{request}”: {outcome}',
  recentHeading: 'Recently decided requests',
  recentLoading: 'Loading decided requests…',
  recentEmpty: 'Nothing has been decided yet.',
  recentRetry: 'Try again',
  recentShowMore: 'Show older',
  recentMore: 'Older requests are available.',
  rowNoBatchReadable: 'Open this request to read its call before approving.',
  rowNoBatchWithheld: 'Open this request to decide it.',
  rowNoBatchUnknown: 'Open this request to read it before approving.',
  rowNoBatchUnmatched: 'Requester not matched to a member. Open this request before approving.',
  batchApproveSelected: 'Approve selected ({count})',
  batchPrompt:
    'Approve {count} requests as listed, without opening them? Each is approved only if it is still the one you see here.',
  batchConfirm: 'Confirm approving {count}',
  batchCancel: 'Cancel',
  batchSending: 'Sending your decisions…',
  batchDone:
    '{approved} approved. {failed} were not approved and are still in your queue or have changed.',
  batchAllApproved: '{approved} approved.',
  batchFailed: 'None of the selected requests could be approved.',
  ageNow: 'just now',
  ageMinutes: '{count} min ago',
  ageHours: '{count} h ago',
  ageDays: '{count} d ago',

  // Queue count: rendered by Approvals in its live region, not by the queue
  queueEmpty: 'No requests are waiting for you.',
  countOne: '1 request is waiting for you.',
  countMany: '{count} requests are waiting for you.',

  // Side-effect levels and obligation kinds
  levelRead: 'read',
  levelWrite: 'write',
  levelDelete: 'delete',
  levelExternal: 'external',
  levelAdmin: 'admin',
  obligationToolInvocation: 'Tool call',
  obligationSpending: 'Spending',

  // A summary card: the sentence, the call's content as fields, and Approve and Deny on the card
  cardReadFullToApprove: 'Read full message to approve',
  cardShowDetails: 'Show details',
  cardHideDetails: 'Hide details',
  cardLoadingContent: 'Loading what it wants to do…',
  cardMoreFields: '{count} more fields',
  cardNoArguments: 'This call has no arguments.',
  // Why a card shows no arguments. The card shows no digest, so unlike the detail's `call*` sentences these name none.
  cardDigestOnlyOpen:
    'The arguments of this call are not shown to you. You are approving the call as the agent sent it.',
  cardDigestOnlyFinal: 'The arguments of this call are not shown.',
  cardNoArgumentsReturned: 'No arguments were returned for this request.',
  cardNotEnabled:
    'This tool is not set to show its calls to approvers. You are approving the call as the agent sent it.',
  cardNotSent:
    'The request that opened this approval did not carry the call itself, so none is shown. You are approving the call as the agent sent it.',
  cardWithheld: 'The call itself is not shown to you.',
  cardUpdating: 'Updating to the latest version…',
  pillLevel: '{level}',

  // The card's details (plain language, no ids) and its raw layer (the ids)
  detailsHeading: 'Details',
  detailsWhy: 'Why it needs approval',
  detailsPolicyUnnamed: 'A policy (version {version})',
  detailsWhoCanApprove: 'Who can approve',
  detailsApproverRole: 'role {role}',
  detailsApproverPeople: '{count} named people',
  detailsWaitingOnCount: '{count} in all',
  detailsKind: 'What kind of approval',
  detailsTool: 'Tool',
  detailsRequestedBy: 'Requested by',
  detailsExpires: 'Expires',
  detailsExpiresSoon: 'in under a minute',
  detailsExpiresMinutes: 'in {count} min',
  detailsExpiresHours: 'in {count} h',
  detailsExpiresDays: 'in {count} d',
  detailsExpired: 'expired {age}',
  detailsHistory: 'What has happened',
  rawShow: 'Show the raw approval',
  rawApprovalId: 'Approval ID',
  rawDigest: 'Digest',

  // Detail
  detailHeadingFallback: 'Request details',
  detailClose: 'Close',
  /** The request a host opened by id (a deep link) that no tab lists, shown above the tabs: closing it calls `closeDetail`. */
  focusedClose: 'Close this request',
  detailLoading: 'Loading the request…',
  detailRefreshing: 'Updating…',
  detailNotFound: 'This request is gone, or you can no longer see it.',
  detailUnavailable:
    'The service is temporarily unavailable. This request cannot be decided until it loads.',
  detailRetryCountdown: 'Trying again in {seconds} seconds.',
  detailRetryingNow: 'Trying again now…',
  detailRetryNow: 'Try again',
  detailForbidden: 'You do not have access to this request.',
  signInAgain: 'Sign in again',

  // Facts about the request
  factTool: 'Tool',
  factLevel: 'Side-effect level',
  factKind: 'Kind',
  factWaitingOn: 'Approvers who can decide',
  factRequester: 'Requested by',
  factAgent: 'Agent',
  factAgentParent: 'Parent: {parent}',
  factRun: 'Run',
  factRunKind: 'Run kind: {kind}',
  factScope: 'Scope',
  factPolicy: 'Policy',
  factPolicyVersion: 'Version {version}',
  factContinuation: 'Continuation',
  factCreated: 'Created',
  factExpires: 'Expires',
  factState: 'State',
  factOutcome: 'Outcome',
  factDecidedBy: 'Decided by',
  factDecidedAt: 'Decided at',

  // The call
  callFullHeading: 'The full call, as returned for this request',
  callViewHeading: 'The call, as this request is allowed to show it',
  callViewFinalHeading: 'What this request showed of the call',
  viewMasked: 'Masked fields',
  viewWithheld: '{count} fields withheld',
  viewWithheldOne: '1 field withheld',
  viewOthersWithheld: 'Fields the policy does not name are withheld.',
  viewOthersRedacted: 'Fields the policy does not name show as [redacted].',
  viewByOpener:
    'The system that opened this request hid these values before this service received them.',
  viewUnreadable:
    'Some values of this call may be hidden or masked, and the details of what was hidden could not be read.',
  requesterUnmatched:
    'This requester could not be matched to a member. Check that you are not approving your own request.',
  proposalViewsHeading: 'What approvers will see',
  proposalViewShowsMore: 'Approvers of {tool} calls will see more of their arguments than today.',
  proposalViewShowsNoMore:
    'Changes what approvers of {tool} calls see, and shows nothing more than today.',
  proposalViewShowsMoreFor:
    '{subject} on {tool}: approvers will see more of the arguments than today.',
  proposalViewShowsNoMoreFor:
    '{subject} on {tool}: changes what approvers see, and shows nothing more than today.',
  callFullToggle: 'Show the full call',
  callDigestOnlyLoaded:
    'The arguments of this call are not shown to you. You are approving the call identified by this digest.',
  callDigestOnlyResolved:
    'The arguments of this call are not shown. The call is identified by this digest.',
  callNoArgumentsReturned:
    'No arguments were returned for this request. The call is identified by this digest.',
  callNotEnabled:
    'This tool is not set to show its calls to approvers, so only the digest identifies the call. You are approving the call identified by this digest.',
  callNotSent:
    'The request that opened this approval did not carry the call itself, so none is shown. You are approving the call identified by this digest.',
  callWithheld: 'The call itself is not shown to you. The call is identified by this digest.',
  callDigestLabel: 'Digest',
  callCopyDigest: 'Copy digest',
  callCopied: 'Digest copied.',
  callCopyFailed: 'The digest could not be copied. Select it and copy it by hand.',
  callShowAll: 'Show all',
  callMoreCharacters: '{count} more characters',
  jsonMoreItems: '[… {count} items]',
  jsonMoreMembers: '{… {count} members}',
  callNestedNotShown: '{count} nested parts are shown only as counts.',
  callInexactNumbers:
    '{count} numbers in this call cannot be shown exactly by this browser, so it cannot be approved or denied here.',
  callDuplicateKey:
    'This call names the key "{key}" more than once, so the text below may differ from what is sent. It cannot be approved or denied here.',
  callTooLarge: 'This call is too large to display, so it cannot be approved or denied here.',

  // A policy-set proposal (`tool:noblecloak:propose-policy-set`)
  proposalHeading: 'What approving this does',
  proposalPoliciesHeading: 'Policies',
  proposalSubjectEveryone: 'Everyone',
  proposalSubjectRole: 'Role {key}',
  proposalSubjectAgent: 'Agent {id}',
  proposalSubjectService: 'Service principal {id}',
  proposalSubjectOrganization: 'The organisation',
  proposalSubjectOther: '{type} {id}',
  proposalAllTools: 'Every tool',
  proposalToolOnServer: '{tool} on {server}',
  proposalRow: '{tool}: {mode} ({kind})',
  proposalModeAlwaysAllow: 'Allowed',
  proposalModeAsk: 'Ask first',
  proposalModeEscalate: 'Escalate to approvers',
  proposalModeDeny: 'Denied',
  proposalModeNotGranted: 'Not granted',
  proposalKindBaseline: 'baseline',
  proposalKindTightening: 'tightening',
  proposalKindRole: 'role row',
  proposalKindService: 'service row',
  proposalChangesHeading: 'What changes',
  proposalChange: '{subject} on {tool}: {from} → {to}',
  proposalLoosensNothing: 'None of the proposed policies loosens anything.',
  proposalIneffectiveHeading: 'Has no effect',
  proposalIneffective: '{subject} on {tool}: a tighter policy for everyone already applies.',
  proposalGrantsHeading: 'Tools granted',
  proposalGrantsFor: 'For {agent}',
  proposalToolsHeading: 'New tools to register',
  proposalTool: '{tool} ({level} level)',
  proposalToolNoLevel: '{tool}',
  proposalAgentHeading: 'Agent',
  proposalAgentBound: '{agent} is bound to service principal {principal}.',
  proposalAgentKept: '{agent} keeps its current binding.',
  proposalUnreadable:
    'This request could not be read as a policy set, so only the full call is shown.',

  proposalCallNotWhole:
    'The call below cannot be shown whole, so this page does not summarise it. Read the call itself.',

  // Times
  timeUtc: '{time} UTC',

  // History
  requirementsHeading: 'Requirements',
  requirementsMet: '{met} of {total} met',
  undoOfLine: 'This request undoes another call.',
  undoOfOpen: 'Open the original request',
  undoOfId: 'Original request: {id}',
  overLimitHeading: 'This call would pass a spending limit',
  overLimitEach: '{name}: {amount} a {period}, for each caller.',
  overLimitTogether: '{name}: {amount} a {period}, shared by everyone it covers.',
  overLimitDay: 'day',
  overLimitMonth: 'month',
  overLimitBy: '{amount} over it.',
  overLimitResets: 'Resets',
  overLimitUnread: 'It would pass a limit that this version cannot show.',
  overLimitApproving: 'Approving lets this one call through and counts it.',
  requirementWho: 'Who may satisfy it: {approvers}',
  requirementAdmins: 'Administrators of the organisation',
  requirementRoleApprover: 'role {id}',
  requirementUserApprover: 'user {id}',
  requirementExcludesRequester: "The requester can't satisfy it.",
  requirementMet: 'Met',
  requirementPending: 'Pending',
  requirementNotMet: 'Not met',
  requirementNeeded: '{count} approvals needed',
  requirementEligible: 'only {count} eligible',
  requirementMetBy: 'Met by {by}',
  requirementMetByBreakGlass: 'Met by {by} (administrator override)',
  requirementApprovedBy: 'Approved by {by}',
  requirementApprovedByBreakGlass: 'Approved by {by} (administrator override)',
  historyHeading: 'History',
  historyEntry: '{resolution} by {by}',

  // Deciding
  decisionLabel: 'Your decision',
  decisionCallNotWhole:
    'The call above is not shown in full, so it cannot be approved or denied here.',
  decisionDigestChanged:
    'This request changed. Confirm above that you have read the change to approve or deny it.',
  confirmHeading: 'Approve this request?',
  confirmRequest: 'You are about to approve this request: “{request}”.',
  reasonLabel: 'Reason (optional)',
  approve: 'Approve',
  deny: 'Deny',
  confirmApprove: 'Confirm approval',
  confirmCancel: 'Cancel',
  confirmToolRef: 'Exact reference: {ref}.',
  confirmToolRefLong:
    'Exact reference, {length} characters long, SHA-256 starts {digest}: {start} … {end}. The whole reference is in the details.',
  confirmPrompt: 'This request has the {level} level. Confirm that you want to approve it.',
  sending: 'Sending your decision…',
  resultApproved: 'Approved. The request has left your queue.',
  resultDenied: 'Denied. The request has left your queue.',

  // Errors
  errorRender: 'Something went wrong showing this. Try again.',
  requestId: 'Request ID: {requestId}',
  errorUnauthorized: 'Your session has expired.',
  errorForbidden: 'You do not have access to this request.',
  errorNotEligible:
    'You are not eligible to decide this request. If you were just given the role that allows it, this can take up to a minute to take effect.',
  errorNotFound: 'This request is gone, or you can no longer see it.',
  errorInvalidRequest: 'The service did not accept this request.',
  errorRateLimited: 'There have been too many requests. Wait a moment, then try again.',
  errorRateLimitedAfter: 'There have been too many requests. Try again in {seconds} seconds.',
  errorUnavailable: 'The service is temporarily unavailable. Trying again.',
  errorUnavailableAfter: 'The service is temporarily unavailable. Try again in {seconds} seconds.',
  errorEligibilityLookup:
    'The service could not check whether you may decide this request, so nothing is shown or decided. Try again in a moment.',
  errorEligibilityLookupAfter:
    'The service could not check whether you may decide this request, so nothing is shown or decided. Try again in {seconds} seconds.',
  errorUnavailableDecision: 'The service is temporarily unavailable. Try again in a moment.',
  errorUnavailableWithdrawal:
    'The service is temporarily unavailable, so the request may not have been withdrawn. Try again in a moment.',
  errorNetwork: 'The network connection failed.',
  errorTokenUnavailable: 'Could not get a token for this request; it was not sent.',
  errorUnsupported: 'This service does not support that action.',
  errorMalformed: 'The service sent a reply this page could not read.',
  errorPrecondition: 'Open the request and wait for it to load before deciding.',
  errorConflict:
    'This request changed while you were looking at it. Open it again to see the latest.',
  digestChangedAcknowledge: 'I have read the changed request',
  errorMayBeDecided: 'The request may already have been decided: check the queue.',
  errorAlreadyResolved: 'This request has already been decided.',
  errorExpired: 'This request has expired.',
  errorInFlight: 'A decision for this request is already being sent.',
  errorCurrentState: 'Its state now: {state}.',

  // Action status (the creator's view of one request)
  statusLoading: 'Loading the status of this request…',
  statusUpdating: 'Updating…',
  statusStale: 'This status may be out of date.',
  statusNotFound: 'This request is gone, or you can no longer see it.',
  statusForbidden: 'You do not have access to this request.',
  statusUnavailable:
    'The service is temporarily unavailable. The status will load when it is back.',
  statusError: 'The status of this request could not be read.',
  statusRetry: 'Try again',
  statusFactState: 'Status',
  statusFactSince: 'Requested',
  statusFactWaitingOn: 'Waiting on',
  statusFactOnDeny: 'If it is denied',
  statusFactOutcome: 'Outcome',
  statePending: 'Waiting for a decision',
  stateApproved: 'Approved, not yet used',
  stateRejected: 'Denied',
  stateConsumed: 'Approved and used',
  stateExpired: 'Expired without a decision',
  stateWithdrawn: 'Withdrawn',
  stateOther: 'Unknown status: {state}',
  waitingOnCount: '{count} can decide',
  waitingOnNone: 'No one the service knows of can decide',
  waitingOnUnknown: 'Unknown: the service did not say who can decide',
  onDenyResume: 'The run carries on without this action',
  onDenyHalt: 'The run stops',
  onDenyNotStated: 'Not stated: the service did not say what a denial does',
  outcomeLoading: 'Loading the outcome…',
  outcomeSucceeded: 'Succeeded',
  outcomeFailed: 'Failed',
  outcomeUnknown: 'Reported as unknown',
  outcomeRecorded: '{result}, recorded {time}',
  outcomeUnavailable: 'Outcome not available: {reason}',
  outcomeReasonNoRecord: 'no outcome has been recorded',
  outcomeReasonForbidden: 'you cannot read the outcome record',
  outcomeReasonNoOutcome: 'the record states no outcome',
  outcomeReasonNotFound: 'the outcome record was not found',
  outcomeReasonUnauthorized: 'your session has expired',
  outcomeReasonUnavailable: 'the outcome record could not be read',
  outcomeReasonMalformed: 'the outcome record is not one this version can read',
} as const;

/** The key of every string the component renders. */
export type ApprovalsLabelKey = keyof typeof DEFAULT_LABELS;

/** What a host passes as `labels`: any of the component's strings, each replaced by its own text. */
export type ApprovalsLabels = Partial<Readonly<Record<ApprovalsLabelKey, string>>>;

export type Translate = (
  key: ApprovalsLabelKey,
  values?: Readonly<Record<string, string | number>>
) => string;

/** Builds the lookup the component uses: the host's label when given, the default otherwise. */
export function createTranslate(labels: ApprovalsLabels | undefined): Translate {
  return (key, values) => {
    const template: string = labels?.[key] ?? DEFAULT_LABELS[key];
    if (values === undefined) return template;
    return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const value = values[name];
      return value === undefined ? whole : String(value);
    });
  };
}
