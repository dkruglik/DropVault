import type { AdminDrop } from '@dropvault/shared';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { useAdminDrops } from '../hooks/useDrops';
import { DropsTable } from './DropsTable';
import { KpiTile } from './KpiTile';
import { Pager } from './Pager';
import { PauseDialog } from './PauseDialog';
import classes from './backoffice.module.css';

export function DropsPage() {
  const [page, setPage] = useState(1);
  const { data, error, isPending } = useAdminDrops(page);
  const [targetId, setTargetId] = useState<string | null>(null);
  const closeDialog = useCallback(() => setTargetId(null), []);

  return (
    <section className={classes.page} aria-labelledby="drops-heading">
      <div className={classes.heading}>
        <h1 id="drops-heading">Drops</h1>
        <nav aria-label="Back office" className={classes.actions}>
          <Link to="/admin/drops/new">Create drop</Link>
          <Link to="/admin/orders">Orders</Link>
        </nav>
      </div>
      <KpiTile />
      {isPending ? <p role="status">Loading drops…</p> : null}
      {error !== null && data === undefined ? (
        <p role="alert">
          {describeError(error)} {errorReference(error)}
        </p>
      ) : null}
      {data?.drops.length === 0 ? <p>No drops yet. Create the first one.</p> : null}
      {data !== undefined && data.drops.length > 0 ? <DropsTable drops={data.drops} onToggle={(drop: AdminDrop) => setTargetId(drop.id)} /> : null}
      <Pager page={page} pages={data === undefined ? 1 : Math.ceil(data.total / data.pageSize)} onPage={setPage} />
      {targetId === null ? null : <PauseDialog drop={data?.drops.find((d) => d.id === targetId)} onDone={closeDialog} />}
    </section>
  );
}
