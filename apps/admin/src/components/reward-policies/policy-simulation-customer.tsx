'use client';

import type { components } from '@hamidian/contracts';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { useCampaignSelection } from '@/lib/campaigns/campaign-selection';
import { formatAdminPhone } from '@/lib/presentation/formatters';

export type SimulationCustomer = components['schemas']['WalletCustomerOptionDto'];
export type SimulationCustomerContext = components['schemas']['WalletSimulationCustomerDto'];

function customerName(customer: SimulationCustomer) {
  return [customer.firstName, customer.lastName].filter(Boolean).join(' ') || 'مشتری بدون نام';
}

export function SimulationCustomerPicker({
  customer,
  onChange,
}: {
  customer: SimulationCustomer | null;
  onChange: (customer: SimulationCustomer | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const term = query.trim();
  const search = useCampaignSelection<SimulationCustomer[]>(
    open && term.length >= 2 ? '/api/reward-policies/customers/search' : null,
    250,
    JSON.stringify({ q: term }),
  );
  function select(value: SimulationCustomer | null) {
    onChange(value);
    setOpen(false);
    setQuery('');
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <FormField id="simulation-customer" label="مشتری سناریو">
        {(control) => (
          <DialogTrigger asChild>
            <Button
              {...control}
              variant="outline"
              className="min-h-10 w-full min-w-0 justify-start font-medium"
            >
              <span className="truncate">{customer ? customerName(customer) : 'مشتری فرضی'}</span>
            </Button>
          </DialogTrigger>
        )}
      </FormField>
      <DialogContent
        dir="rtl"
        title="انتخاب مشتری"
        description="با نام یا شمارهٔ موبایل جست‌وجو کنید."
      >
        <div className="space-y-4">
          <FormField id="simulation-customer-query" label="جست‌وجوی مشتری">
            {(control) => (
              <Input
                {...control}
                type="search"
                maxLength={80}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            )}
          </FormField>
          {search.loading && (
            <p role="status" className="text-sm">
              در حال جست‌وجو…
            </p>
          )}
          {search.failed && (
            <Alert tone="danger">
              جست‌وجو انجام نشد.{' '}
              <Button size="sm" variant="outline" onClick={search.retry}>
                تلاش دوباره
              </Button>
            </Alert>
          )}
          {search.data &&
            (search.data.length ? (
              <ul className="space-y-2">
                {search.data.map((option) => (
                  <li key={option.id}>
                    <Button
                      variant="outline"
                      className="flex w-full flex-wrap justify-between"
                      onClick={() => select(option)}
                    >
                      <span>{customerName(option)}</span>
                      <bdi>{formatAdminPhone(option.phone)}</bdi>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="text-sm">
                مشتری پیدا نشد.
              </p>
            ))}
          <Button variant="ghost" onClick={() => select(null)}>
            استفاده از مشتری فرضی
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
