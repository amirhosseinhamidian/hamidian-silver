import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { EditUserProfileDialog } from './edit-user-profile-dialog';
import type { ManagedUser } from '@/lib/user-management/user-management-model';

const user: ManagedUser = {
  id: '10000000-0000-4000-8000-000000000001',
  phone: '+989120000000',
  firstName: 'علی',
  lastName: 'حمیدیان',
  isActive: true,
  phoneVerifiedAt: null,
  lastLoginAt: null,
  createdAt: '2026-08-01T10:00:00.000Z',
  updatedAt: '2026-09-01T10:00:00.000Z',
  activeSessionCount: 1,
  roles: [],
  effectivePermissions: [],
};

afterEach(() => vi.unstubAllGlobals());

it('populates the profile and submits only changed names once while saving', async () => {
  const pending = Promise.withResolvers<Response>();
  const fetcher = vi.fn().mockReturnValue(pending.promise);
  vi.stubGlobal('fetch', fetcher);
  const onSaved = vi.fn();
  render(
    <EditUserProfileDialog
      user={user}
      onClose={vi.fn()}
      onSaved={onSaved}
      restoreFocus={vi.fn()}
    />,
  );

  const firstName = screen.getByLabelText('نام');
  const save = screen.getByText('ذخیره تغییرات').closest('button')!;
  expect(firstName).toHaveValue('علی');
  expect(screen.getByLabelText('نام خانوادگی')).toHaveValue('حمیدیان');
  expect(screen.getByLabelText('شماره موبایل')).toHaveAttribute('readonly');
  expect(save).toBeDisabled();
  fireEvent.change(firstName, { target: { value: ' ' } });
  expect(screen.getByText('نام را وارد کنید.')).toBeInTheDocument();
  expect(save).toBeDisabled();
  fireEvent.change(firstName, { target: { value: '  رضا  ' } });
  const form = firstName.closest('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(`/api/admin-users/${user.id}/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ firstName: 'رضا' }),
  });
  expect(save).toBeDisabled();
  const updated = { ...user, firstName: 'رضا' };
  pending.resolve(Response.json(updated));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
});

it('preserves input on error and lets the admin cancel', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({}, { status: 400 })));
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(
    <EditUserProfileDialog
      user={user}
      onClose={onClose}
      onSaved={onSaved}
      restoreFocus={vi.fn()}
    />,
  );

  const lastName = screen.getByLabelText('نام خانوادگی');
  fireEvent.change(lastName, { target: { value: '123' } });
  fireEvent.submit(lastName.closest('form')!);
  expect(await screen.findByText(/نام و نام خانوادگی را با حروف/)).toBeInTheDocument();
  expect(lastName).toHaveValue('123');
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('انصراف'));
  expect(onClose).toHaveBeenCalledOnce();
});
