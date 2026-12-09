import { DvButton } from '../../../shared/ds';
import classes from './backoffice.module.css';

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className={classes.actions}>
      <DvButton type="button" variant="default" size="xs" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </DvButton>
      <span>
        Page {page} of {pages}
      </span>
      <DvButton type="button" variant="default" size="xs" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </DvButton>
    </nav>
  );
}
