import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CartRecoveryReport } from './cart-recovery-report';

const report = {
  saved: 17,
  abandoned: 7,
  restored: 2,
  ordered: 1,
  paid: 1,
  policy: { remindersEnabled: true, idleHours: 24, retentionDays: 14 },
};

afterEach(() => vi.unstubAllGlobals());

it('ignores a late response from the Strict Mode cleanup and cancels pending requests on exit', async () => {
  const requests: { signal: AbortSignal; respond: (response: Response) => void }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((respond) => {
          requests.push({ signal: init.signal!, respond });
        }),
    ),
  );
  const { unmount } = render(
    <StrictMode>
      <CartRecoveryReport canEdit={false} />
    </StrictMode>,
  );
  expect(requests).toHaveLength(2);
  expect(requests[0].signal.aborted).toBe(true);
  await act(async () => requests[0].respond(Response.json(report)));
  expect(screen.queryByText('سبدهای ذخیره‌شده در ۳۰ روز گذشته')).toBeNull();
  unmount();
  expect(requests[1].signal.aborted).toBe(true);
  expect(requests[1].signal.reason).toMatchObject({ name: 'AbortError' });
});

it('displays a real network error and reloads the report after retry', async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error('Network failed'))
    .mockResolvedValueOnce(Response.json(report));
  vi.stubGlobal('fetch', fetcher);
  const { unmount } = render(<CartRecoveryReport canEdit={false} />);
  expect(await screen.findByText('گزارش بازیابی سبد در دسترس نیست.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'دریافت دوباره' }));
  expect(await screen.findByText('سبدهای ذخیره‌شده در ۳۰ روز گذشته')).toBeVisible();
  expect(screen.queryByText('گزارش بازیابی سبد در دسترس نیست.')).toBeNull();
  unmount();
  expect(fetcher.mock.calls[1][1].signal.aborted).toBe(false);
});
