import type { AdminDrop } from '@dropvault/shared';
import { DropRow } from './DropRow';
import classes from './backoffice.module.css';

export function DropsTable({ drops, onToggle }: { drops: readonly AdminDrop[]; onToggle: (drop: AdminDrop) => void }) {
  return (
    <div role="region" aria-labelledby="drops-heading" tabIndex={0} className={classes.tableWrap}>
      <table className={classes.table}>
        <thead>
          <tr>
            <th scope="col">Drop</th>
            <th scope="col">State</th>
            <th scope="col">Stock</th>
            <th scope="col">Price</th>
            <th scope="col">Window</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {drops.map((drop) => (
            <DropRow key={drop.id} drop={drop} onToggle={onToggle} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
