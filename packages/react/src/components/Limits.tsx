/**
 * The Limits section: call limits and spending limits, the built-in ceiling on calls, what each published spending
 * limit has used, and the tools that can move money and do not say how much.
 */
import type { PoliciesController, PolicySubject, ToolInfo } from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import { ceilingReplacedBy, coveringLimits, fieldsOf, newFields } from './limit-form-model.js';
import type { LimitFields, LimitKind } from './limit-form-model.js';
import { LimitForm, coveringText, describeLimit } from './LimitForm.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { policyName } from './permissions-parts.js';
import { PolicySection } from './policy-section.js';
import { SpendingUsage } from './SpendingUsage.js';
import { useNc } from './slots.js';

export function limitKinds(controller: PoliciesController): LimitKind[] {
  return [
    ...(controller.facts?.callLimits === true ? (['call_limit'] as const) : []),
    ...(controller.facts?.spendingLimits === true ? (['spending'] as const) : []),
  ];
}

export function Limits({
  controller,
  t,
  subjectText,
  onOpenTool,
  onSignIn,
  hidden,
}: {
  readonly controller: PoliciesController;
  readonly t: PermissionsTranslate;
  readonly subjectText: (subject: PolicySubject) => string;
  readonly onOpenTool?: ((tool: ToolInfo) => void) | undefined;
  readonly onSignIn?: (() => void) | undefined;
  readonly hidden: boolean;
}) {
  const { Button } = useNc();
  const kinds = limitKinds(controller);
  const [first] = kinds;
  if (first === undefined) return null;
  const ceiling = controller.facts?.callCeiling;
  // Where one replaces the ceiling for everyone, another begun from the row would only add to it.
  const replacing = ceilingReplacedBy(controller.others);
  const silent =
    controller.facts?.spendingLimits === true
      ? controller.tools.filter((tool) => tool.spendMissing === true && tool.status === 'active')
      : [];

  return (
    <PolicySection<LimitFields>
      hidden={hidden}
      controller={controller}
      t={t}
      heading={t('limitsHeading')}
      newLabel={t('limitNew')}
      emptyText={t('limitsEmpty')}
      kinds={kinds}
      sentence={(_view, policy) => describeLimit(policy, t, subjectText)}
      beforePublish={(policy) =>
        coveringText(
          coveringLimits(
            { ...policy, targets: policy.targets ?? 'all' },
            controller.others,
            policy.id
          ),
          t
        )
      }
      details={(policy, view) =>
        // Not shown while hidden, so that what has been used is read again after a reload.
        !hidden && view.kind === 'spending' && controller.facts?.spendingLimits === true ? (
          <SpendingUsage
            key={`${policy.id}:${String(policy.version)}`}
            controller={controller}
            policyId={policy.id}
            total={view.total}
            timeZone={view.timeZone}
            t={t}
            subjectText={subjectText}
          />
        ) : null
      }
      extraRows={(open) =>
        ceiling === undefined ? null : (
          <li>
            <strong>{t('limitBuiltIn')}</strong>
            <p>{t('limitCeiling', { calls: ceiling.calls })}</p>
            {replacing.length === 0 ? null : (
              <p>
                {t('limitCeilingReplaced', {
                  names: replacing.map((policy) => policyName(policy, t)).join(', '),
                })}
              </p>
            )}
            {open === undefined || replacing.length > 0 ? null : (
              <Button
                type="button"
                variant="secondary"
                aria-label={t('limitCeilingChangeNamed')}
                onClick={() => {
                  open(
                    newFields('call_limit', {
                      subjects: [{ type: 'organization' }],
                      calls: String(ceiling.calls),
                      callPer: 'minute',
                    })
                  );
                }}
              >
                {t('limitCeilingChange')}
              </Button>
            )}
          </li>
        )
      }
      footer={
        silent.length === 0 ? null : (
          <div className="nc-perm-silent">
            <p>{t('limitSpendMissing', { count: silent.length })}</p>
            <ul className="nc-perm-list">
              {silent.map((tool) => (
                <li key={tool.id}>
                  {onOpenTool === undefined ? (
                    <code>{escapeInvisible(tool.toolRef)}</code>
                  ) : (
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => {
                        onOpenTool(tool);
                      }}
                    >
                      {escapeInvisible(tool.toolRef)}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {onOpenTool === undefined ? (
              <p className="nc-muted">{t('limitSpendMissingWhere')}</p>
            ) : null}
          </div>
        )
      }
      form={(target, done, cancel) => (
        <LimitForm
          controller={controller}
          t={t}
          subjectText={subjectText}
          kinds={kinds}
          editing={target.editing}
          initial={
            target.editing !== undefined &&
            (target.view?.kind === 'call_limit' || target.view?.kind === 'spending')
              ? fieldsOf(target.editing, target.view)
              : (target.preset ?? newFields(first))
          }
          onDone={done}
          onCancel={cancel}
          onSignIn={onSignIn}
        />
      )}
      onSignIn={onSignIn}
    />
  );
}
