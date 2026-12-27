import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CurrentExpenseForm } from '@/components/current-expenses/current-expense-form';
import { SupplierTransferDetails } from '@/components/supplier-transfers/supplier-transfer-detail';
import { SupplierTransferForm } from '@/components/supplier-transfers/supplier-transfer-form';
import { endpoint as expenseEndpoint, type Category } from '@/lib/current-expenses/model';
import {
  transferEndpoint,
  type Transfer,
  type TransferDetail,
  type TransferDocument,
} from '@/lib/supplier-transfers/client';

const supplier = {
  id: '11000000-0000-4000-8000-000000000001',
  name: 'تأمین‌کنندهٔ آزمایشی',
  isActive: true,
};
const transfer: Transfer = {
  id: '12000000-0000-4000-8000-000000000001',
  supplierId: supplier.id,
  supplierName: supplier.name,
  nature: 'PURCHASE',
  paidDay: '2026-12-27',
  amountToman: '240000',
  purchaseDay: '2026-12-24',
  purchaseToman: '200000',
  accountId: null,
  accountLabel: null,
  posted: true,
  note: 'یادداشت خرید آزمایشی',
  version: 1,
};
const expenseId = '13000000-0000-4000-8000-000000000001';
const expenseCategory: Category = {
  id: '14000000-0000-4000-8000-000000000001',
  name: 'دستهٔ آزمایشی',
  isActive: true,
  version: 1,
};
const receipt = new File(['mock first receipt'], 'receipt.png', { type: 'image/png' });
const receiptTwo = new File(['mock second receipt'], 'receipt-2.png', { type: 'image/png' });
const invoice = new File(['mock invoice'], 'invoice.pdf', { type: 'application/pdf' });
const prefix = `${transferEndpoint}/${transfer.id}/documents`;
const receiptLabel = 'رسید واریز (اختیاری)';
const invoiceLabel = 'فاکتور خرید (اختیاری)';
const expenseLabel = 'رسید یا فاکتور (اختیاری)';

const revokeObjectURL = vi.fn();

beforeEach(() => {
  const nativeUrl = globalThis.URL;
  let created = 0;
  vi.stubGlobal(
    'URL',
    Object.assign(class extends nativeUrl {}, {
      createObjectURL: () => `blob:https://admin.local/${++created}`,
      revokeObjectURL,
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function choose(label: string, ...files: File[]) {
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { files } });
}

function multipartNames(init?: RequestInit) {
  expect(init?.body).toBeInstanceOf(FormData);
  return (init?.body as FormData).getAll('files').map((file) => (file as File).name);
}

function submit(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function createTransferForm() {
  const onSaved = vi.fn();
  render(
    <SupplierTransferForm
      mode="create"
      initialSupplier={supplier.id}
      suppliers={[supplier]}
      accounts={[]}
      canSelect={false}
      canAttach
      onSaved={onSaved}
    />,
  );
  return onSaved;
}

it('keeps files after a failed transfer, retries only a failed document group, and starts the next deposit empty', async () => {
  let deposits = 0;
  let invoices = 0;
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === transferEndpoint) {
      deposits++;
      return deposits === 1
        ? Response.json({}, { status: 400 })
        : Response.json({
            id: deposits === 2 ? transfer.id : '12000000-0000-4000-8000-000000000002',
          });
    }
    if (path === prefix + '/RECEIPT') {
      expect(multipartNames(init)).toEqual(['receipt.png', 'receipt-2.png']);
      return Response.json({ documents: [] });
    }
    if (path === prefix + '/INVOICE') {
      expect(multipartNames(init)).toEqual(['invoice.pdf']);
      invoices++;
      return Response.json({}, { status: invoices === 1 ? 502 : 201 });
    }
    throw new Error('Unexpected request: ' + path);
  });
  vi.stubGlobal('fetch', fetch);
  const onSaved = createTransferForm();
  fireEvent.change(screen.getByRole('textbox', { name: 'مبلغ واریز (تومان)' }), {
    target: { value: '240000' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'فرم برای واریزی بعدی باز بماند' }));
  choose(receiptLabel, receipt, receiptTwo);
  choose(invoiceLabel, invoice);
  expect(await screen.findByRole('button', { name: 'مشاهدهٔ receipt.png' })).toBeVisible();
  submit('ثبت واریزی');
  expect(await screen.findByRole('alert')).toHaveTextContent('اندازه یا نوع مستندات');
  expect(screen.getByText('receipt.png')).toBeVisible();
  expect(screen.getByText('receipt-2.png')).toBeVisible();
  expect(screen.getByText('invoice.pdf')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(onSaved).not.toHaveBeenCalled();

  submit('ثبت واریزی');
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('بارگذاری فاکتور خرید کامل نشد'),
  );
  expect(screen.queryByText('receipt.png')).not.toBeInTheDocument();
  expect(screen.queryByText('receipt-2.png')).not.toBeInTheDocument();
  expect(screen.getByText('invoice.pdf')).toBeVisible();
  expect(onSaved).not.toHaveBeenCalled();
  expect(revokeObjectURL).toHaveBeenCalled();

  submit('تکمیل مستندات');
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(transfer.id, true));
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'مبلغ واریز (تومان)' })).toHaveValue('');
  fireEvent.change(screen.getByRole('textbox', { name: 'مبلغ واریز (تومان)' }), {
    target: { value: '170000' },
  });
  submit('ثبت واریزی');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    transferEndpoint,
    transferEndpoint,
    prefix + '/RECEIPT',
    prefix + '/INVOICE',
    prefix + '/INVOICE',
    transferEndpoint,
  ]);
});

const recordedReceipt: TransferDocument = {
  id: '15000000-0000-4000-8000-000000000001',
  category: 'RECEIPT',
  mimeType: 'image/png',
  createdAt: '2026-12-27T12:00:00.000Z',
  sizeBytes: 32,
};
const recordedInvoice: TransferDocument = {
  ...recordedReceipt,
  id: '15000000-0000-4000-8000-000000000002',
  category: 'INVOICE',
  mimeType: 'application/pdf',
};
const detail: TransferDetail = { ...transfer, returns: [], revisions: [] };

function details(readDocuments: boolean, writeDocuments: boolean) {
  return (
    <SupplierTransferDetails
      id={transfer.id}
      revision={0}
      canCorrect
      canReturn
      readDocuments={readDocuments}
      writeDocuments={writeDocuments}
      onCorrect={vi.fn()}
      onReturn={vi.fn()}
    />
  );
}

it('loads the private gallery by category and refreshes only documents after adding files to a transfer', async () => {
  let uploaded = false;
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === `${transferEndpoint}/${transfer.id}`) return Response.json(detail);
    if (path === prefix)
      return Response.json(uploaded ? [recordedReceipt, recordedInvoice] : [recordedReceipt]);
    if (path === `${prefix}/${recordedReceipt.id}`) {
      return new Response('mock receipt image', {
        headers: { 'Content-Type': 'application/octet-stream' },
      });
    }
    if (path === prefix + '/INVOICE') {
      expect(multipartNames(init)).toEqual(['invoice.pdf']);
      uploaded = true;
      return Response.json({ documents: [recordedInvoice] });
    }
    throw new Error('Unexpected request: ' + path);
  });
  vi.stubGlobal('fetch', fetch);
  render(details(true, true));
  const receiptGroup = await screen.findByRole('region', { name: 'رسیدهای واریز ثبت‌شده' });
  fireEvent.click(
    await within(receiptGroup).findByRole('button', { name: 'مشاهدهٔ رسید واریز ۱' }),
  );
  const viewer = screen.getByRole('dialog', { name: 'رسید واریز ۱' });
  expect(within(viewer).getByRole('link', { name: 'دریافت فایل اصلی' })).toHaveAttribute(
    'href',
    `${prefix}/${recordedReceipt.id}`,
  );
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(viewer).not.toBeInTheDocument());
  expect(screen.getByText('یادداشت خرید آزمایشی')).toBeVisible();
  expect(screen.getByRole('button', { name: 'اصلاح واریزی' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'ثبت برگشت وجه' })).toBeVisible();

  choose(invoiceLabel, invoice);
  submit('افزودن مستندات');
  const invoiceGroup = await screen.findByRole('region', { name: 'فاکتورهای خرید ثبت‌شده' });
  expect(
    within(invoiceGroup).getByRole('link', { name: 'دریافت فایل اصلی فاکتور خرید ۱' }),
  ).toHaveAttribute('href', `${prefix}/${recordedInvoice.id}`);
  expect(screen.getByText('مستندات اضافه شدند.')).toBeVisible();
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
  const paths = fetch.mock.calls.map(([path]) => path);
  expect(paths.filter((path) => path === `${transferEndpoint}/${transfer.id}`)).toHaveLength(1);
  expect(paths.filter((path) => path === prefix)).toHaveLength(2);
  expect(paths).not.toContain(`${prefix}/${recordedInvoice.id}`);
});

it('keeps a failed details upload available without reading documents for a write-only role', async () => {
  let sent = 0;
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === `${transferEndpoint}/${transfer.id}`) return Response.json(detail);
    expect(path).toBe(prefix + '/INVOICE');
    expect(multipartNames(init)).toEqual(['invoice.pdf']);
    return Response.json({}, { status: ++sent === 1 ? 502 : 201 });
  });
  vi.stubGlobal('fetch', fetch);
  render(details(false, true));
  await screen.findByText('یادداشت خرید آزمایشی');
  choose(invoiceLabel, invoice);
  submit('افزودن مستندات');
  expect(await screen.findByRole('alert')).toHaveTextContent('بارگذاری فاکتور خرید کامل نشد');
  expect(screen.getByText('invoice.pdf')).toBeVisible();
  submit('افزودن مستندات');
  expect(await screen.findByText('مستندات اضافه شدند.')).toBeVisible();
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
  expect(fetch.mock.calls.map(([path]) => path)).not.toContain(prefix);
});

function createExpenseForm(canAttach = true) {
  const onSave = vi.fn();
  render(
    <CurrentExpenseForm
      kind="OPERATING"
      initialCategory={expenseCategory.id}
      categories={[expenseCategory]}
      accounts={[]}
      canSelect={false}
      canAttach={canAttach}
      onSave={onSave}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'مبلغ (تومان)' }), {
    target: { value: '310000' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'مورد هزینه / توضیحات' }), {
    target: { value: 'هزینهٔ آزمایشی' },
  });
  return onSave;
}

it('keeps expense files through an ambiguous response, reuses the record request, and retries only the upload once the record is known', async () => {
  const submissions: unknown[] = [];
  let sent = 0;
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === expenseEndpoint) {
      submissions.push(JSON.parse(String(init?.body)));
      return submissions.length === 1
        ? Response.json({}, { status: 502 })
        : Response.json({ id: expenseId });
    }
    expect(path).toBe(`${expenseEndpoint}/${expenseId}/documents`);
    expect(multipartNames(init)).toEqual(['receipt.png', 'invoice.pdf']);
    return Response.json({}, { status: ++sent === 1 ? 502 : 201 });
  });
  vi.stubGlobal('fetch', fetch);
  const onSave = createExpenseForm();
  choose(expenseLabel, receipt, invoice);
  const button = screen.getByRole('button', { name: 'ثبت هزینه' });
  const form = button.closest('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await screen.findByText('برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText('receipt.png')).toBeVisible();
  expect(screen.getByText('invoice.pdf')).toBeVisible();

  submit('ثبت هزینه');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('پرداخت ثبت شد.'));
  expect(submissions).toHaveLength(2);
  expect(submissions[0]).toEqual(submissions[1]);
  expect(submissions[0]).toMatchObject({
    categoryId: expenseCategory.id,
    amountToman: '310000',
    kind: 'OPERATING',
    description: 'هزینهٔ آزمایشی',
  });
  expect(screen.getByText('receipt.png')).toBeVisible();
  expect(screen.getByText('invoice.pdf')).toBeVisible();
  expect(onSave).not.toHaveBeenCalled();

  submit('تکمیل مستند');
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expenseId));
  expect(submissions).toHaveLength(2);
  expect(sent).toBe(2);
  expect(screen.queryByText('receipt.png')).not.toBeInTheDocument();
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
});

it.each([true, false])(
  'allows expense creation without documents, with attachment permission %s',
  async (canAttach) => {
    const fetch = vi.fn(async () => Response.json({ id: expenseId }));
    vi.stubGlobal('fetch', fetch);
    const onSave = createExpenseForm(canAttach);
    expect(Boolean(screen.queryByLabelText(expenseLabel, { selector: 'input' }))).toBe(canAttach);
    submit('ثبت هزینه');
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expenseId));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      expenseEndpoint,
      expect.objectContaining({ method: 'POST' }),
    );
  },
);
