import type { DropStateName } from '@dropvault/shared';
import { DvBadge } from '../../../shared/ds';
import { STATE_LABEL } from '../dropState';

const COLOR: Record<DropStateName, string> = {
  upcoming: 'blue',
  live: 'green',
  sold_out: 'gray',
  ended: 'gray',
};

/** The state is always spelled out, never colour alone. */
export function DropStateBadge({ state, paused }: { state: DropStateName; paused: boolean }) {
  return (
    <span style={{ display: 'inline-flex', gap: '0.375rem', flexWrap: 'wrap' }}>
      <DvBadge color={COLOR[state]}>{STATE_LABEL[state]}</DvBadge>
      {paused ? <DvBadge color="orange">Paused</DvBadge> : null}
    </span>
  );
}
