'use client';

import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { toPersianDigits } from '@/lib/presentation/formatters';
import type { AdminSupplier, ProductSourcingInput } from '@/lib/suppliers/suppliers-model';
import { SupplierSheet } from '../suppliers/supplier-sheet';

export function ProductSourcingFields({
  suppliers,
  value,
  canWrite,
  onChange,
}: Readonly<{
  suppliers: readonly AdminSupplier[];
  value: ProductSourcingInput;
  canWrite: boolean;
  onChange: (value: ProductSourcingInput) => void;
}>) {
  const id = useId();
  const [created, setCreated] = useState<AdminSupplier[]>([]);
  const choices = [
    ...suppliers.filter((supplier) => supplier.active),
    ...created.filter((supplier) => !suppliers.some(({ id }) => id === supplier.id)),
  ];
  const selected = value.supplierIds.map((id) => ({
    value: id,
    label: choices.find((supplier) => supplier.id === id)?.name ?? 'تأمین‌کننده خارج از دسترس',
  }));
  function addSupplier(supplierId: string) {
    if (value.supplierIds.includes(supplierId) || value.supplierIds.length >= 100) return;
    onChange({
      ...value,
      supplierIds: [...value.supplierIds, supplierId],
      preferredSupplierId: value.supplierIds.length ? value.preferredSupplierId : supplierId,
    });
  }

  return (
    <Card title="تأمین محصول">
      <div className="space-y-4">
        <p className="text-sm text-[var(--admin-color-muted)]">
          فهرست زیر برای تأمین‌کنندگان بیرونی است. موجودی گالری در بخش موجودی هر تنوع ثبت می‌شود.
        </p>
        {selected.length ? (
          <ul className="space-y-2">
            {selected.map(({ label, value: supplierId }) => (
              <li key={supplierId} className="flex items-center justify-between gap-3">
                <span>
                  {label}
                  {supplierId === value.preferredSupplierId ? ' · پیش‌فرض' : ''}
                </span>
                {canWrite ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`حذف اتصال ${label}`}
                    onClick={() =>
                      onChange({
                        ...value,
                        supplierIds: value.supplierIds.filter((id) => id !== supplierId),
                        preferredSupplierId:
                          value.preferredSupplierId === supplierId
                            ? null
                            : value.preferredSupplierId,
                      })
                    }
                  >
                    حذف
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">تأمین‌کننده‌ای برای محصول انتخاب نشده است.</p>
        )}
        {canWrite ? (
          <>
            {value.supplierIds.length >= 100 ? (
              <Alert tone="warning">سقف ۱۰۰ تأمین‌کننده برای این محصول تکمیل است.</Alert>
            ) : (
              <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
                <FormField id={`${id}-add`} label="انتخاب تأمین‌کننده بیرونی">
                  {(props) => (
                    <Select
                      {...props}
                      value=""
                      placeholder="انتخاب تأمین‌کننده"
                      options={choices
                        .filter(({ id }) => !value.supplierIds.includes(id))
                        .map(({ id, name }) => ({ value: id, label: name }))}
                      onValueChange={addSupplier}
                    />
                  )}
                </FormField>
                <SupplierSheet
                  triggerLabel="افزودن سریع تأمین‌کننده"
                  onCreated={(supplier) => {
                    setCreated((current) => [...current, supplier]);
                    addSupplier(supplier.id);
                  }}
                />
              </div>
            )}
            {selected.length ? (
              <FormField id={`${id}-default`} label="تأمین‌کننده پیش‌فرض">
                {(props) => (
                  <Select
                    {...props}
                    value={value.preferredSupplierId ?? 'none'}
                    options={[{ value: 'none', label: 'بدون انتخاب دستی' }, ...selected]}
                    onValueChange={(id) =>
                      onChange({ ...value, preferredSupplierId: id === 'none' ? null : id })
                    }
                  />
                )}
              </FormField>
            ) : null}
            <FormField
              id={`${id}-preparation`}
              label="زمان آماده‌سازی این محصول (روز)"
              hint="اگر خالی باشد، زمان پیش‌فرض تأمین‌کننده استفاده می‌شود."
            >
              {(props) => (
                <Input
                  {...props}
                  value={toPersianDigits(value.preparationDays)}
                  inputMode="numeric"
                  onChange={(event) => onChange({ ...value, preparationDays: event.target.value })}
                />
              )}
            </FormField>
          </>
        ) : value.preparationDays ? (
          <p className="text-sm">
            زمان آماده‌سازی این محصول {toPersianDigits(value.preparationDays)} روز
          </p>
        ) : null}
      </div>
    </Card>
  );
}
