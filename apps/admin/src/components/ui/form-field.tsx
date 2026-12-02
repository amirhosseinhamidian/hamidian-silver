import type { ReactNode } from 'react';

import { cn } from '@/lib/ui/cn';

export type FormFieldControlProps = Readonly<{
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}>;

type FormFieldProps = Readonly<{
  id: string;
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  labelClassName?: string;
  children: (controlProps: FormFieldControlProps) => ReactNode;
}>;

export function FormField({
  id,
  label,
  hint,
  error,
  required = false,
  className,
  labelClassName,
  children,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label
        htmlFor={id}
        className={cn('text-xs font-semibold text-[var(--admin-color-muted)]', labelClassName)}
      >
        {label}
        {required ? (
          <span aria-hidden="true" className="text-[var(--admin-color-danger)]">
            {' *'}
          </span>
        ) : null}
      </label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
      })}
      {hint ? (
        <p id={hintId} className="text-xs leading-5 text-[var(--admin-color-subtle)]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs leading-5 text-[var(--admin-color-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
