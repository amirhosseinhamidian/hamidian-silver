import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FinanceAccountsView } from './finance-accounts-view';

const cash = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'CASH',
  label: 'صندوق آزمایشی',
  isActive: true,
  isArchived: false,
  balanceComplete: false,
  balanceToman: null,
  defaults: ['PAYOUT'],
  bankName: null,
  accountLastFour: null,
  cardLastFour: null,
  gatewayCode: null,
};
const bank = {
  ...cash,
  id: '00000000-0000-4000-8000-000000000002',
  kind: 'BANK',
  label: 'حساب آزمایشی',
  bankName: 'بانک آزمایشی',
  accountLastFour: '0002',
  defaults: [],
};

afterEach(() => vi.unstubAllGlobals());

it('shows unknown balances and gives a read-only user no write actions', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([cash])),
  );
  render(<FinanceAccountsView canManage={false} />);

  expect(await screen.findAllByText('صندوق آزمایشی')).toHaveLength(2);
  expect(screen.getByText('ماندهٔ قطعی در دسترس نیست.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'افزودن حساب' })).toBeNull();
  expect(screen.queryByRole('button', { name: /غیرفعال کردن/ })).toBeNull();
});

it('creates an account-only bank through the shared quick-add form', async () => {
  const calls = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? Response.json(bank, { status: 201 }) : Response.json([bank]),
  );
  vi.stubGlobal('fetch', calls);
  render(<FinanceAccountsView canManage />);
  fireEvent.click(screen.getByRole('button', { name: 'افزودن حساب' }));
  fireEvent.change(screen.getByLabelText('نام بانک'), { target: { value: 'بانک آزمایشی' } });
  fireEvent.change(screen.getByLabelText('نام صاحب حساب'), { target: { value: 'صاحب آزمایشی' } });
  fireEvent.change(screen.getByLabelText('شماره حساب'), { target: { value: '100002' } });
  fireEvent.click(screen.getByRole('button', { name: 'ثبت حساب' }));

  await waitFor(() => {
    const post = calls.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      kind: 'BANK',
      bankName: 'بانک آزمایشی',
      holderName: 'صاحب آزمایشی',
      accountNumber: '100002',
    });
  });
  expect(await screen.findByText('حساب ثبت شد.')).toBeVisible();
});
