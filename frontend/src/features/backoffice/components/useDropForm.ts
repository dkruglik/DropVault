import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../../../shared/lib/api-client';
import { useCreateDrop } from '../hooks/useDrops';
import { buildRequest, EMPTY_FORM, firstInvalid, serverErrors, type FieldErrors, type FieldName, type FormValues } from './createDropModel';
import { controlProps } from './FormField';

/** Form state, validation against the shared contract, submit and server field-error mapping. */
export function useDropForm() {
  const navigate = useNavigate();
  const create = useCreateDrop();
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const submitting = useRef(false);
  const [focusField, setFocusField] = useState<{ field: FieldName } | null>(null);

  // Move focus to the first invalid control after the error state has rendered.
  useEffect(() => {
    if (focusField !== null) document.getElementById(`drop-${focusField.field}`)?.focus();
  }, [focusField]);

  const fail = (next: FieldErrors): void => {
    setErrors(next);
    const field = firstInvalid(next);
    if (field !== null) setFocusField({ field });
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // A second submit in the same tick (double Enter) sees the ref before React re-renders `isPending`.
    if (submitting.current || create.isPending) return;
    const built = buildRequest(values, Date.now());
    if (!built.ok) return fail(built.errors);
    setErrors({});
    submitting.current = true;
    create.mutate(built.request, {
      onSettled: () => {
        submitting.current = false;
      },
      onSuccess: () => void navigate('/admin'),
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') fail(serverErrors(error.fields, values));
      },
    });
  };

  const bind = (field: FieldName) => ({
    ...controlProps(field, errors[field]),
    value: values[field],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      const { value } = e.target;
      setValues((v) => ({ ...v, [field]: value }));
      setErrors((errs) => (errs[field] === undefined ? errs : { ...errs, [field]: undefined }));
    },
  });

  const fieldFailure = create.error instanceof ApiError && create.error.code === 'VALIDATION_FAILED' && firstInvalid(errors) !== null;
  return { bind, errors, submit, create, showServerError: create.isError && !fieldFailure };
}

export type DropForm = ReturnType<typeof useDropForm>;
