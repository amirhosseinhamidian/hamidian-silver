import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import type { AdminWarehouse } from '@/lib/inventory/inventory-model';
import { toPersianDigits } from '@/lib/presentation/formatters';

export function ProductInitialStockFields({
  id,
  number,
  warehouses,
  warehouse,
  quantity,
  quantityError,
  warehouseError,
  disabled,
  onWarehouseChange,
  onQuantityChange,
}: Readonly<{
  id: string;
  number: string;
  warehouses: readonly AdminWarehouse[];
  warehouse: AdminWarehouse | undefined;
  quantity: string;
  quantityError?: string;
  warehouseError?: string;
  disabled: boolean;
  onWarehouseChange: (value: string) => void;
  onQuantityChange: (value: string) => void;
}>) {
  return (
    <>
      <FormField
        id={`${id}-stock-warehouse`}
        label={`انبار موجودی اولیهٔ تنوع ${number}`}
        error={warehouseError}
        hint={
          warehouse && !warehouse.isDefault
            ? 'موجودی این انبار در خرید آنلاین از انبار پیش‌فرض قابل استفاده نیست.'
            : undefined
        }
      >
        {(props) => (
          <Select
            {...props}
            value={warehouse?.id ?? ''}
            placeholder="انتخاب انبار فعال"
            disabled={disabled}
            options={warehouses.map(({ id, name, isDefault }) => ({
              value: id,
              label: isDefault ? `${name} (پیش‌فرض)` : name,
            }))}
            onValueChange={onWarehouseChange}
          />
        )}
      </FormField>
      <FormField
        id={`${id}-stock-quantity`}
        label={`تعداد موجودی اولیهٔ تنوع ${number}`}
        hint="خالی یعنی ثبت‌نشده. برای انبار خالی، ۰ وارد کنید."
        error={quantityError}
      >
        {(props) => (
          <Input
            {...props}
            value={quantity}
            placeholder="مثلاً ۳"
            inputMode="numeric"
            disabled={disabled}
            onChange={(event) => onQuantityChange(toPersianDigits(event.currentTarget.value))}
          />
        )}
      </FormField>
    </>
  );
}
