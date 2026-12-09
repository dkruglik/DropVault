import type { AdminDrop } from '@dropvault/shared';
import { useEffect } from 'react';
import { useSetPaused } from '../hooks/useDrops';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * D21: confirm, then pause or resume one drop. `drop` is the current row from the polled list, so the
 * label and the action follow a change made elsewhere while the dialog is open. `onDone` runs after
 * success or Cancel, and when the drop is no longer on the page (`drop` undefined).
 */
export function PauseDialog({ drop, onDone }: { drop: AdminDrop | undefined; onDone: () => void }) {
  const setPaused = useSetPaused();
  useEffect(() => {
    if (drop === undefined) onDone();
  }, [drop, onDone]);
  if (drop === undefined) return null;
  return (
    <ConfirmDialog
      title={drop.paused ? `Resume ${drop.title}?` : `Pause ${drop.title}?`}
      confirmLabel={drop.paused ? 'Resume drop' : 'Pause drop'}
      pending={setPaused.isPending}
      error={setPaused.error}
      onConfirm={() => setPaused.mutate({ id: drop.id, paused: !drop.paused }, { onSuccess: onDone })}
      onCancel={onDone}
    >
      <p>
        {drop.paused
          ? 'Players can reserve units again.'
          : 'New reservations are rejected until you resume. Existing holds can still be paid and expire normally.'}
      </p>
    </ConfirmDialog>
  );
}
