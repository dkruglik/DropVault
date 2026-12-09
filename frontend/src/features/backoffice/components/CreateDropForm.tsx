import { Link } from 'react-router';
import { DvButton } from '../../../shared/ds';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { DropIdentityFields, DropSaleFields } from './DropFields';
import { useDropForm } from './useDropForm';
import classes from './backoffice.module.css';

export function CreateDropForm() {
  const form = useDropForm();
  return (
    <section className={classes.page} aria-labelledby="create-heading">
      <h1 id="create-heading">Create drop</h1>
      <p className={classes.hint}>All fields are required. Times are in your local time zone.</p>
      <form noValidate onSubmit={form.submit} className={classes.form}>
        <DropIdentityFields bind={form.bind} errors={form.errors} />
        <DropSaleFields bind={form.bind} errors={form.errors} />
        {form.showServerError ? (
          <p role="alert">
            {describeError(form.create.error)} {errorReference(form.create.error)}
          </p>
        ) : null}
        <div className={classes.actions}>
          <DvButton type="submit" loading={form.create.isPending}>
            Create drop
          </DvButton>
          <Link to="/admin">Cancel</Link>
        </div>
      </form>
    </section>
  );
}
