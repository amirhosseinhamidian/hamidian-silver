'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { endpoint, type Category } from '@/lib/current-expenses/model';

export function ExpenseCategoryForm({
  category,
  onSaved,
  onCancel,
}: {
  category?: Category;
  onSaved: (category: Category) => void;
  onCancel?: () => void;
}) {
  const formId = useId();
  const [active, setActive] = useState(category?.isActive ?? true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const operation = useRef<{ name: string; id: string } | null>(null);
  const busy = useRef(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (busy.current) return;
    const form = event.currentTarget;
    const name = String(new FormData(form).get('name') ?? '').trim();
    if (!name) {
      setError('نام دسته را وارد کنید.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (!operation.current || operation.current.name !== name)
        operation.current = { name, id: crypto.randomUUID() };
      const body = category
        ? { name, isActive: active, version: category.version }
        : operation.current;
      const row = await requestFinanceResource<Category>(
        `${endpoint}/categories${category ? `/${category.id}` : ''}`,
        {
          method: category ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      operation.current = null;
      form.reset();
      onSaved(row);
    } catch (issue) {
      setError(
        issue instanceof FinanceRequestError && issue.status === 409
          ? 'نام دسته تکراری است یا نسخهٔ آن تغییر کرده است.'
          : issue instanceof Error
            ? issue.message
            : 'ذخیرهٔ دسته انجام نشد.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3" aria-busy={pending}>
      <FormField id={formId} label="نام دسته هزینه" required>
        {(control) => (
          <Input
            {...control}
            name="name"
            maxLength={100}
            disabled={pending}
            defaultValue={category?.name ?? ''}
          />
        )}
      </FormField>
      {category && (
        <Checkbox
          label="دسته فعال است"
          checked={active}
          disabled={pending}
          onChange={(event) => setActive(event.target.checked)}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'در حال ذخیره…' : 'ذخیره دسته'}
        </Button>
        {onCancel && (
          <Button variant="outline" type="button" onClick={onCancel} disabled={pending}>
            بازگشت
          </Button>
        )}
      </div>
    </form>
  );
}

export function ManageExpenseCategories({
  categories,
  onSaved,
}: {
  categories: readonly Category[];
  onSaved: (item: Category) => void;
}) {
  const [editing, setEditing] = useState<Category>();
  const [message, setMessage] = useState('');
  return (
    <div className="space-y-4">
      <ExpenseCategoryForm
        key={editing?.id ?? 'new'}
        category={editing}
        onCancel={editing ? () => setEditing(undefined) : undefined}
        onSaved={(item) => {
          onSaved(item);
          setEditing(undefined);
          setMessage('دسته ذخیره شد.');
        }}
      />
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {categories.length === 0 && <p className="text-sm">دسته‌ای ثبت نشده است.</p>}
      <ul className="divide-y divide-[var(--admin-color-border)]">
        {categories.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-2 py-2">
            <span>
              {item.name} {item.isActive ? '' : '· غیرفعال'}
            </span>
            <Button
              variant="outline"
              type="button"
              size="sm"
              aria-label={`ویرایش دسته ${item.name}`}
              onClick={() => {
                setMessage('');
                setEditing(item);
              }}
            >
              ویرایش
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
