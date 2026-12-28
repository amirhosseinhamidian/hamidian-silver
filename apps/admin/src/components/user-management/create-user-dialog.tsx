'use client';

import { useState, type FormEvent } from 'react';
import type { components } from '@hamidian/contracts';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import type { AdminRole } from '@/lib/auth/access-control';
import { parseManagedUser, type ManagedUser } from '@/lib/user-management/user-management-model';

export function CreateUserDialog({
  roles,
  onCreated,
}: Readonly<{
  roles: readonly Readonly<{ code: AdminRole; label: string }>[];
  onCreated: (user: ManagedUser) => void;
}>) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [error, setError] = useState('');
  const formId = 'create-admin-user';

  function changeOpen(next: boolean) {
    if (pending) return;
    setPhoneError('');
    setError('');
    setOpen(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const roleCodes = roles
      .filter(({ code }) => values.getAll('role').includes(code))
      .map(({ code }) => code);
    setPhoneError('');
    setError('');
    if (!roleCodes.length) {
      setError('حداقل یک نقش را انتخاب کنید.');
      return;
    }
    const body: components['schemas']['CreateAdminUserDto'] = {
      phone: String(values.get('phone') ?? '').trim(),
      firstName: String(values.get('firstName') ?? '').trim() || undefined,
      lastName: String(values.get('lastName') ?? '').trim() || undefined,
      roleCodes,
    };
    setPending(true);
    try {
      const response = await fetch('/api/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 409) {
        setPhoneError('این شماره موبایل قبلاً ثبت شده است.');
        return;
      }
      if (response.status === 400) {
        setError('شمارهٔ موبایل ایران و نقش‌های انتخاب‌شده را بررسی کنید.');
        return;
      }
      if (response.status === 401 || response.status === 403) {
        setError('برای ایجاد کاربر با حساب مدیر دارای مجوز وارد شوید.');
        return;
      }
      const user = response.ok ? parseManagedUser(await response.json()) : null;
      if (!user) throw new Error('Invalid create-user response.');
      onCreated(user);
      setOpen(false);
    } catch {
      setError('ایجاد کاربر انجام نشد. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button>ایجاد کاربر جدید</Button>
      </DialogTrigger>
      <DialogContent
        title="ایجاد کاربر جدید"
        description="کاربر برای اولین ورود، کد یک‌بارمصرف را با همین شماره دریافت می‌کند."
        size="sm"
        hideClose={pending}
        footer={
          <>
            <Button variant="outline" disabled={pending} onClick={() => changeOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form={formId} loading={pending}>
              ایجاد حساب
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className="space-y-4">
          <FormField id={`${formId}-phone`} label="شماره موبایل" required error={phoneError}>
            {(props) => (
              <Input
                {...props}
                type="tel"
                name="phone"
                dir="ltr"
                autoComplete="off"
                maxLength={32}
                required
                disabled={pending}
                onChange={() => setPhoneError('')}
              />
            )}
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id={`${formId}-first-name`} label="نام">
              {(props) => <Input {...props} name="firstName" maxLength={100} disabled={pending} />}
            </FormField>
            <FormField id={`${formId}-last-name`} label="نام خانوادگی">
              {(props) => <Input {...props} name="lastName" maxLength={100} disabled={pending} />}
            </FormField>
          </div>
          <fieldset disabled={pending} className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">نقش‌های کاربر</legend>
            {roles.map(({ code, label }) => (
              <Checkbox
                key={code}
                id={`${formId}-${code}`}
                label={label}
                name="role"
                value={code}
                defaultChecked={code === 'USER'}
              />
            ))}
          </fieldset>
          {error && <Alert tone="danger">{error}</Alert>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
