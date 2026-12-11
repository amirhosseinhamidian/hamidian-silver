import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { AdminSidebarBrand } from '@/components/layout/admin-sidebar-brand';

afterEach(() => vi.useRealTimers());

it('updates the Persian date, time and occasion at midnight in Tehran', () => {
  vi.useFakeTimers({ now: new Date('2026-12-20T20:29:59Z') });

  const { unmount } = render(<AdminSidebarBrand />);
  expect(screen.getByText('SILVER JEWELRY')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'داشبورد مدیریت گالری حمیدیان' })).toHaveAttribute(
    'href',
    '/',
  );
  expect(screen.getByText('۲۳:۵۹').closest('time')).toHaveTextContent('۲۹ آذر');
  expect(screen.queryByText('شب یلدا')).not.toBeInTheDocument();

  act(() => vi.advanceTimersByTime(1_000));
  expect(screen.getByText('۰۰:۰۰').closest('time')).toHaveTextContent('۳۰ آذر');
  expect(screen.getByText('شب یلدا')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'مناسبت‌های امروز' })).toHaveTextContent(
    'شب‌نشینی خانوادگی در بلندترین شب سال.',
  );

  act(() => vi.advanceTimersByTime(86_400_000));
  expect(screen.getByText('۰۰:۰۰').closest('time')).toHaveTextContent('۱ دی');
  expect(screen.queryByText('شب یلدا')).not.toBeInTheDocument();
  unmount();
});
