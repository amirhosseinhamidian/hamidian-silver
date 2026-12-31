'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import type { components } from '@hamidian/contracts';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { formatAdminPhone } from '@/lib/presentation/formatters';
import { parseManagedUser, type ManagedUser } from '@/lib/user-management/user-management-model';

const names = [
  ['firstName', 'نام'],
  ['lastName', 'نام خانوادگی'],
] as const;

const saveErrors: Partial<Record<number, string>> = {
  400: 'نام و نام خانوادگی را با حروف و نشانه‌های رایج نام وارد کنید.',
  401: 'نشست مدیریتی منقضی شده است. دوباره وارد شوید.',
  403: 'مجوز ویرایش اطلاعات کاربران را ندارید.',
  404: 'حساب کاربر پیدا نشد.',
};

export function EditUserProfileDialog({
  user,
  onClose,
  onSaved,
  restoreFocus,
}: Readonly<{
  user: ManagedUser;
  onClose: () => void;
  onSaved: (user: ManagedUser) => void;
  restoreFocus: () => void;
}>) {
  const formId = useId();
  const submitting = useRef(false);
  const [values, setValues] = useState({
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const body: components['schemas']['UpdateAdminUserProfileDto'] = {};
  const fieldErrors: Partial<Record<keyof typeof values, string>> = {};
  for (const [field, label] of names) {
    const value = values[field].trim().normalize('NFC');
    if (values[field] === (user[field] ?? '') || value === user[field]) continue;
    body[field] = value;
    if (!value) fieldErrors[field] = `${label} را وارد کنید.`;
  }
  const canSave = Object.keys(body).length > 0 && Object.keys(fieldErrors).length === 0;

  function close() {
    if (!submitting.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError('');
    const fallback = 'ذخیرهٔ اطلاعات کاربر انجام نشد. دوباره تلاش کنید.';
    try {
      const response = await fetch(`/api/admin-users/${encodeURIComponent(user.id)}/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setError(saveErrors[response.status] ?? fallback);
        return;
      }
      const updated = parseManagedUser(await response.json());
      if (updated?.id !== user.id) throw new Error('Invalid user profile response.');
      onSaved(updated);
    } catch {
      setError(fallback);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        title="ویرایش اطلاعات کاربر"
        size="sm"
        hideClose={pending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(`${formId}-firstName`)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
        footer={
          <>
            <Button variant="outline" disabled={pending} onClick={close}>
              انصراف
            </Button>
            <Button type="submit" form={formId} loading={pending} disabled={!canSave}>
              ذخیره تغییرات
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className="space-y-4">
          {names.map(([field, label]) => (
            <FormField
              key={field}
              id={`${formId}-${field}`}
              label={label}
              error={fieldErrors[field]}
            >
              {(props) => (
                <Input
                  {...props}
                  value={values[field]}
                  onChange={(event) => {
                    setValues({ ...values, [field]: event.target.value });
                    setError('');
                  }}
                  maxLength={100}
                  disabled={pending}
                />
              )}
            </FormField>
          ))}
          <FormField id={`${formId}-phone`} label="شماره موبایل" hint="فقط خواندنی">
            {(props) => (
              <Input
                {...props}
                type="tel"
                dir="ltr"
                value={formatAdminPhone(user.phone)}
                className="bg-[var(--admin-color-surface-subtle)]"
                readOnly
              />
            )}
          </FormField>
          {error && <Alert tone="danger">{error}</Alert>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
