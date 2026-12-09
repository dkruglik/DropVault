import { Link, useParams } from 'react-router';
import { ReceiptView } from './ReceiptView';
import classes from './purchases.module.css';

export function ReceiptPage() {
  const { id = '' } = useParams();
  return (
    <section className={classes.page} aria-labelledby="receipt-heading">
      <h1 id="receipt-heading">Receipt</h1>
      <ReceiptView id={id} />
      <p>
        <Link to="/purchases">My purchases</Link>
      </p>
    </section>
  );
}
