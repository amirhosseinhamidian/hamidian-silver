import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UserManagementView } from '@/components/user-management/user-management-view';
import type { UserManagementSnapshot } from '@/lib/user-management/user-management-model';

const snapshot: UserManagementSnapshot = {
  users: [
    {
      id: '10000000-0000-4000-8000-000000000001',
      phone: '09120000000',
      firstName: 'علی',
      lastName: 'حمیدیان',
      isActive: true,
      phoneVerifiedAt: null,
      lastLoginAt: '2026-09-01T10:00:00.000Z',
      createdAt: '2026-08-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
      activeSessionCount: 1,
      roles: [
        {
          code: 'ADMIN',
          name: 'Admin',
          assignedAt: '2026-08-01T10:00:00.000Z',
          permissions: ['orders.read'],
        },
      ],
      effectivePermissions: ['orders.read'],
    },
  ],
  roles: [
    {
      code: 'ADMIN',
      name: 'Admin',
      description: 'Operational access',
      permissions: [{ code: 'orders.read', name: 'Read orders', description: null }],
    },
  ],
};

describe('user management view', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders user identity, role, and read-only notice', () => {
    render(
      <UserManagementView
        snapshot={snapshot}
        failed={false}
        currentUserId={snapshot.users[0]!.id}
        canWrite={false}
        isManager={false}
      />,
    );

    expect(screen.getAllByText('علی حمیدیان').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ادمین عملیات').length).toBeGreaterThan(0);
    expect(screen.getByText(/دسترسی شما فقط برای مشاهده است/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ایجاد کاربر جدید' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'عملیات علی حمیدیان' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'جزئیات' }));
    expect(
      within(screen.getByRole('dialog')).queryByText('ویرایش اطلاعات'),
    ).not.toBeInTheDocument();
  });

  it('shows a safe error state when the API payload fails', () => {
    render(
      <UserManagementView
        snapshot={{ users: [], roles: [] }}
        failed
        currentUserId="current-user"
        canWrite
        isManager
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('اطلاعات کاربران دریافت نشد');
  });

  it('hides creation from a non-manager with write access', () => {
    render(
      <UserManagementView
        snapshot={snapshot}
        failed={false}
        currentUserId="operator"
        canWrite
        isManager={false}
      />,
    );
    expect(screen.queryByRole('button', { name: 'ایجاد کاربر جدید' })).not.toBeInTheDocument();
  });

  it('keeps the form on a duplicate number and lists the new manager after correction', async () => {
    const managerRole = {
      code: 'MANAGER' as const,
      name: 'Manager',
      description: null,
      permissions: [
        { code: 'finance.documents.write' as const, name: 'Manage documents', description: null },
      ],
    };
    const user = {
      ...snapshot.users[0]!,
      id: 'new-user',
      phone: '+989120000001',
      firstName: 'رضا',
      lastName: null,
      lastLoginAt: null,
      activeSessionCount: 0,
      roles: [
        {
          code: 'MANAGER',
          name: 'Manager',
          assignedAt: '2026-08-01T10:00:00.000Z',
          permissions: ['finance.documents.write'],
        },
      ],
      effectivePermissions: ['finance.documents.write'],
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({}, { status: 409 }))
      .mockResolvedValueOnce(Response.json(user, { status: 201 }));
    vi.stubGlobal('fetch', fetcher);
    render(
      <UserManagementView
        snapshot={{ ...snapshot, roles: [...snapshot.roles, managerRole] }}
        failed={false}
        currentUserId="manager"
        canWrite
        isManager
      />,
    );
    fireEvent.click(screen.getByText('ایجاد کاربر جدید'));
    const title = screen.getByText('ایجاد کاربر جدید', { selector: 'h2' });
    const dialog = within(title.closest<HTMLElement>('[role=dialog]')!);
    const phone = dialog.getByLabelText(/^شماره موبایل/);
    fireEvent.change(phone, { target: { value: '۰۹۱۲۰۰۰۰۰۰۰' } });
    fireEvent.change(dialog.getByLabelText('نام'), {
      target: { value: 'رضا' },
    });
    fireEvent.click(dialog.getByLabelText('مدیر ارشد'));
    fireEvent.click(dialog.getByText('ایجاد حساب'));
    expect(await dialog.findByText('این شماره موبایل قبلاً ثبت شده است.')).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(dialog.getByLabelText('نام')).toHaveValue('رضا');
    fireEvent.change(phone, { target: { value: '۰۹۱۲۰۰۰۰۰۰۱' } });
    fireEvent.click(dialog.getByText('ایجاد حساب'));
    expect(await screen.findByText(/حساب جدید ایجاد شد/)).toBeInTheDocument();
    expect(screen.getAllByText('رضا').length).toBeGreaterThan(0);
    expect(fetcher).toHaveBeenLastCalledWith(
      '/api/admin-users',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ phone: '۰۹۱۲۰۰۰۰۰۰۱', firstName: 'رضا', roleCodes: ['MANAGER'] }),
      }),
    );
  });
});
