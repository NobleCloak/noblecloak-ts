/**
 * The line of an approval that undoes another call (contract rev 24, `Approval.undo_of`), with the way to the
 * original. Nothing for any other approval.
 */
import { escapeInvisible } from './format-json.js';
import type { Translate } from './labels.js';
import { useNc } from './slots.js';

export function UndoLine({
  approval,
  t,
  onOpen,
}: {
  readonly approval: object;
  readonly t: Translate;
  /** Opens the original. Without it the original is named by its id. */
  readonly onOpen?: ((id: string) => void) | undefined;
}) {
  const { Button } = useNc();
  const member = (approval as { undo_of?: unknown }).undo_of;
  if (member === undefined || member === null) return null;
  // A member that cannot be read still says the request is an undo; it only has nothing to open.
  const value = (member as { approval_id?: unknown }).approval_id;
  const id = typeof value === 'string' && value !== '' ? value : undefined;
  return (
    <div className="nc-undo-of">
      <p>{t('undoOfLine')}</p>
      {id === undefined ? null : onOpen === undefined ? (
        <p className="nc-muted">
          <bdi>{t('undoOfId', { id: escapeInvisible(id) })}</bdi>
        </p>
      ) : (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onOpen(id);
          }}
        >
          {t('undoOfOpen')}
        </Button>
      )}
    </div>
  );
}
