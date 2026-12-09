import { Link } from 'react-router';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { useKpi } from '../hooks/useDrops';
import classes from './backoffice.module.css';

/** D22: both counters are expected to be 0; a value above 0 is a visible breach that needs manual action. */
export function KpiTile() {
  const { data, error } = useKpi();
  if (data === undefined) {
    return error === null ? <p role="status">Loading counters…</p> : <p role="alert">{describeError(error)} {errorReference(error)}</p>;
  }
  return (
    <section aria-label="Payment health" className={classes.kpis}>
      <div className={classes.kpi} data-testid="kpi-paidUnfulfilled" data-alert={String(data.paidUnfulfilled > 0)}>
        <p className={classes.kpiLabel}>Paid but unfulfilled</p>
        <p className={classes.kpiValue}>{data.paidUnfulfilled}</p>
        <p className={classes.kpiHint}>{data.paidUnfulfilled > 0 ? 'Needs action: refunds overdue' : 'Target is 0'}</p>
      </div>
      <div className={classes.kpi} data-testid="kpi-refundFailed" data-alert={String(data.refundFailed > 0)}>
        <p className={classes.kpiLabel}>
          <Link to="/admin/orders?status=refund_failed">Refund failed</Link>
        </p>
        <p className={classes.kpiValue}>{data.refundFailed}</p>
        <p className={classes.kpiHint}>{data.refundFailed > 0 ? 'Needs action: retry the refund' : 'Nothing to retry'}</p>
      </div>
    </section>
  );
}
