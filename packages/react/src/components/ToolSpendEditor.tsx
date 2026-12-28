/**
 * How one registered tool spends money (contract rev 23 `Tool.spend`): where a call's amount is, in which unit, and
 * where its currency is or which it always is, with an example of what a call will count as. Saving replaces the
 * declaration; it can also be removed. Only an administrator writes it: after a 403 the module offers it no longer,
 * and this editor closes. A 403 `entitlement_required` is the plan's refusal, not the caller's: the editor stays and
 * gives the service's reason.
 */
import { useId, useState } from 'react';
import type { SyntheticEvent } from 'react';

import { toolPendingKey } from '../connections-store.js';
import type {
  ConnectionToolInfo,
  ConnectionsController,
  ConnectionsError,
} from '../connections-types.js';
import { currencyDecimals, formatMoney } from '../money.js';
import { SPEND_PATH } from '../tool-spend.js';
import type { ToolSpend } from '../tool-spend.js';
import type { ConnectionsTranslate } from './connections-labels.js';
import { ConnectionsErrorAlert } from './connections-parts.js';
import { escapeInvisible } from './format-json.js';
import { useNc } from './slots.js';

const isPath = (path: string): boolean => path.length <= 512 && SPEND_PATH.test(path);

/**
 * A sample argument and what it will count as, for the path, unit and currency entered: 1250 in minor units, or the
 * same money in whole units. A currency read from the call is shown in US dollars.
 */
export function spendExample(
  path: string,
  unit: 'major' | 'minor',
  currency: string
): { readonly argument: string; readonly counts: string } {
  const decimals = currencyDecimals(currency);
  const amount = 1250 / 10 ** decimals;
  const name = path.startsWith('.') ? path.slice(1) : path;
  return {
    argument: `${name}: ${unit === 'minor' ? '1250' : amount.toFixed(decimals)}`,
    counts: formatMoney(amount, currency),
  };
}

export function ToolSpendEditor({
  controller,
  tool,
  t,
  onSaved,
  onCancel,
  onSignIn,
}: {
  readonly controller: ConnectionsController;
  readonly tool: ConnectionToolInfo;
  readonly t: ConnectionsTranslate;
  /** Called with the sentence that says the declaration was saved or removed. */
  readonly onSaved: (message: string) => void;
  readonly onCancel: () => void;
  readonly onSignIn?: (() => void) | undefined;
}) {
  const { Alert, Button, Input, Label, Select } = useNc();
  const headingId = useId();
  const unitId = useId();
  const sourceId = useId();
  const held = tool.spend;
  const [amountPath, setAmountPath] = useState(held?.amount.path ?? '');
  const [unit, setUnit] = useState<string>(held?.amount.unit ?? '');
  const [source, setSource] = useState(
    held === undefined ? '' : 'fixed' in held.currency ? 'fixed' : 'path'
  );
  const [currencyPath, setCurrencyPath] = useState(
    held !== undefined && 'path' in held.currency ? held.currency.path : ''
  );
  const [code, setCode] = useState(
    held !== undefined && 'fixed' in held.currency ? held.currency.fixed : ''
  );
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<ConnectionsError | undefined>(undefined);
  const busy = controller.pending.has(toolPendingKey(tool.id));
  const toolName = escapeInvisible(tool.toolRef);

  const chosenUnit = unit === 'major' || unit === 'minor' ? unit : undefined;
  const currency: ToolSpend['currency'] | undefined =
    source === 'fixed' && /^[A-Z]{3}$/.test(code)
      ? { fixed: code }
      : source === 'path' && isPath(currencyPath)
        ? { path: currencyPath }
        : undefined;
  const spend: ToolSpend | undefined =
    isPath(amountPath) && chosenUnit !== undefined && currency !== undefined
      ? { amount: { path: amountPath, unit: chosenUnit }, currency }
      : undefined;
  const example =
    isPath(amountPath) && chosenUnit !== undefined
      ? spendExample(
          amountPath,
          chosenUnit,
          currency !== undefined && 'fixed' in currency ? currency.fixed : 'USD'
        )
      : undefined;

  const errorProp = (wrong: boolean, text: string): { error?: string } =>
    attempted && wrong ? { error: text } : {};
  const chooseError = (wrong: boolean, text: string) =>
    attempted && wrong ? (
      <p role="alert" className="nc-field-error">
        {text}
      </p>
    ) : null;

  const write = async (next: ToolSpend | null): Promise<void> => {
    setFailure(undefined);
    const result = await controller.updateToolSpend(tool.id, next);
    if (result.ok) onSaved(t(next === null ? 'spendRemoved' : 'spendSaved', { tool: toolName }));
    else setFailure(result.error);
  };

  return (
    <section className="nc-conn-tool-facts" aria-labelledby={headingId}>
      <h5 id={headingId}>{t('spendHeading', { tool: toolName })}</h5>
      <p className="nc-muted">{t('spendNote')}</p>
      <form
        noValidate
        onSubmit={(event: SyntheticEvent) => {
          event.preventDefault();
          setAttempted(true);
          if (spend !== undefined) void write(spend);
        }}
      >
        <Input
          variant="code"
          label={t('spendAmountPath')}
          placeholder=".amount"
          value={amountPath}
          {...errorProp(!isPath(amountPath), t('spendProblemPath'))}
          onChange={(event) => {
            setAmountPath(event.currentTarget.value);
          }}
        />
        <Label htmlFor={unitId}>{t('spendUnit')}</Label>
        <Select
          id={unitId}
          value={unit}
          placeholder={t('spendChoose')}
          options={[
            { value: 'major', label: t('spendUnitMajor') },
            { value: 'minor', label: t('spendUnitMinor') },
          ]}
          onValueChange={setUnit}
        />
        {chooseError(chosenUnit === undefined, t('spendProblemUnit'))}
        <Label htmlFor={sourceId}>{t('spendCurrency')}</Label>
        <Select
          id={sourceId}
          value={source}
          placeholder={t('spendChoose')}
          options={[
            { value: 'path', label: t('spendCurrencyFromCall') },
            { value: 'fixed', label: t('spendCurrencyFixed') },
          ]}
          onValueChange={setSource}
        />
        {chooseError(source === '', t('spendProblemCurrency'))}
        {source === 'path' ? (
          <Input
            variant="code"
            label={t('spendCurrencyPath')}
            placeholder=".currency"
            value={currencyPath}
            {...errorProp(!isPath(currencyPath), t('spendProblemPath'))}
            onChange={(event) => {
              setCurrencyPath(event.currentTarget.value);
            }}
          />
        ) : source === 'fixed' ? (
          <Input
            variant="code"
            label={t('spendCurrencyCode')}
            placeholder="USD"
            value={code}
            {...errorProp(!/^[A-Z]{3}$/.test(code), t('spendProblemCode'))}
            onChange={(event) => {
              setCode(event.currentTarget.value.toUpperCase());
            }}
          />
        ) : null}
        <p role="status">
          {example === undefined ? null : (
            <>
              <code>{escapeInvisible(example.argument)}</code>{' '}
              {t(source === 'path' ? 'spendExampleInDollars' : 'spendExample', {
                amount: example.counts,
              })}
            </>
          )}
        </p>
        {failure === undefined ? null : failure.code === 'entitlement_required' ? (
          // The plan's refusal is said in the service's words: the caller may still be an administrator.
          <Alert variant="danger" role="alert" className="nc-error">
            <p>
              {t('errorEntitlement', { detail: escapeInvisible(failure.detail ?? failure.title) })}
            </p>
          </Alert>
        ) : (
          <ConnectionsErrorAlert error={failure} t={t} context="admin" onSignIn={onSignIn} />
        )}
        <div className="nc-conn-actions">
          <Button type="submit" loading={busy} disabled={busy}>
            {t('spendSave')}
          </Button>
          {held === undefined ? null : (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void write(null)}
            >
              {t('spendRemove')}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t('spendCancel')}
          </Button>
        </div>
      </form>
    </section>
  );
}
