import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StorefrontTelemetry } from './storefront-telemetry';

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));

vi.mock('next/navigation', () => ({ usePathname }));
vi.mock('./analytics-consent', () => ({
  GoogleAnalytics: () => <span>Google Analytics</span>,
}));
vi.mock('./attribution-landing', () => ({
  AttributionLanding: () => <span>Attribution</span>,
}));

it('excludes the preview shell and its frame from public tracking even with Analytics configured', () => {
  usePathname.mockReturnValue('/campaign-preview');
  const { rerender } = render(<StorefrontTelemetry measurementId="G-FESTIVAL01" />);
  expect(screen.queryByText('Google Analytics')).toBeNull();
  expect(screen.queryByText('Attribution')).toBeNull();

  usePathname.mockReturnValue('/campaigns/festival');
  rerender(<StorefrontTelemetry measurementId="G-FESTIVAL01" />);
  expect(screen.getByText('Google Analytics')).toBeVisible();
  expect(screen.getByText('Attribution')).toBeVisible();
});
