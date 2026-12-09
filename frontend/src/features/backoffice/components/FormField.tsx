import type { ReactNode } from 'react';
import classes from './backoffice.module.css';

/** Props for the control inside a field: id, name and the error wiring (`aria-invalid` only while invalid). */
export function controlProps(field: string, error: string | undefined) {
  return {
    id: `drop-${field}`,
    name: field,
    className: classes.control,
    ...(error === undefined ? {} : { 'aria-invalid': true, 'aria-describedby': `drop-${field}-error` }),
  } as const;
}

export function FormField(props: { field: string; label: string; hint?: string; error: string | undefined; children: ReactNode }) {
  return (
    <div className={classes.field}>
      <label htmlFor={`drop-${props.field}`}>{props.label}</label>
      {props.children}
      {props.hint === undefined ? null : <span className={classes.hint}>{props.hint}</span>}
      {props.error === undefined ? null : (
        <span id={`drop-${props.field}-error`} className={classes.fieldError}>
          {props.error}
        </span>
      )}
    </div>
  );
}
