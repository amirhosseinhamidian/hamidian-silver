import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReferralRiskReviewForm } from './referral-risk-review-form';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

it('sends only the expected revision and the justified decision, and reports a stale case', async () => {
  const caseId = '477fd285-1181-44c6-9d20-059a51ece6a1';
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 409 }));
  vi.stubGlobal('fetch', fetchMock);
  render(<ReferralRiskReviewForm caseId={caseId} revision={2} />);
  const decision = screen.getByRole('radio', { name: 'تأیید پاداش' });
  const form = decision.closest('form')!;
  fireEvent.change(screen.getByLabelText(/دلیل تصمیم/), { target: { value: 'پرداخت بررسی شد' } });
  expect(decision).toBeRequired();
  expect(form.checkValidity()).toBe(false);

  fireEvent.click(decision);
  expect(new FormData(form).get('action')).toBe('ALLOW');
  expect(form.checkValidity()).toBe(true);

  await act(async () => {
    fireEvent.click(within(form).getByRole('button', { name: 'ثبت تصمیم' }));
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(within(form).getByRole('alert')).toHaveTextContent(/وضعیت موجود/);
  const [path, init] = fetchMock.mock.calls[0];
  expect(path).toBe(`/api/referral-risk/review-${caseId}`);
  expect(JSON.parse(String(init?.body))).toEqual({
    expectedRevision: 2,
    action: 'ALLOW',
    reason: 'پرداخت بررسی شد',
  });
});
