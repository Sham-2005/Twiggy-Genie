import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { type CreateAddressPayload } from '../../lib/api-client';
import { addressFormSchema, type AddressFormValues } from '../../lib/auth-validation';
import { Button, Input } from '../ui/primitives';

export interface AddressFormProps {
  onSubmit: (payload: CreateAddressPayload) => Promise<void>;
  submitLabel?: string;
  secondaryAction?: React.ReactNode;
  defaultIsDefault?: boolean;
  defaultCity?: string | undefined;
  initialValues?: Partial<AddressFormValues> | undefined;
}

export function AddressForm({
  onSubmit,
  submitLabel = 'Save address',
  secondaryAction,
  defaultIsDefault = true,
  defaultCity,
  initialValues,
}: AddressFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AddressFormValues>({
    resolver: zodResolver(addressFormSchema),
    defaultValues: {
      label: initialValues?.label ?? 'Home',
      line1: initialValues?.line1 ?? '',
      line2: initialValues?.line2 ?? '',
      landmark: initialValues?.landmark ?? '',
      city: initialValues?.city ?? defaultCity ?? '',
      state: initialValues?.state ?? '',
      postalCode: initialValues?.postalCode ?? '',
      country: initialValues?.country ?? 'IN',
      lat: initialValues?.lat ?? '',
      lng: initialValues?.lng ?? '',
      isDefault: initialValues?.isDefault ?? defaultIsDefault,
    },
  });

  const handleValidSubmit = async (values: AddressFormValues) => {
    const payload: CreateAddressPayload = {
      label: values.label,
      line1: values.line1,
      city: values.city,
      country: values.country.toUpperCase(),
      isDefault: values.isDefault,
      ...(values.line2 ? { line2: values.line2 } : {}),
      ...(values.landmark ? { landmark: values.landmark } : {}),
      ...(values.state ? { state: values.state } : {}),
      ...(values.postalCode ? { postalCode: values.postalCode } : {}),
      ...(values.lat ? { lat: Number(values.lat) } : {}),
      ...(values.lng ? { lng: Number(values.lng) } : {}),
    };
    await onSubmit(payload);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        void handleSubmit(handleValidSubmit)(e);
      }}
      className="space-y-4"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Address label"
          placeholder="Home, Work, Studio…"
          error={errors.label?.message}
          {...register('label')}
        />
        <Input
          label="City"
          placeholder="Bengaluru"
          error={errors.city?.message}
          {...register('city')}
        />
      </div>

      <Input
        label="Street address"
        placeholder="House/Flat no., street, area"
        error={errors.line1?.message}
        {...register('line1')}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Apartment / Suite (optional)"
          placeholder="Floor, wing, building"
          error={errors.line2?.message}
          {...register('line2')}
        />
        <Input
          label="Landmark (optional)"
          placeholder="Near metro station"
          error={errors.landmark?.message}
          {...register('landmark')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Input
          label="State (optional)"
          placeholder="Karnataka"
          error={errors.state?.message}
          {...register('state')}
        />
        <Input
          label="Postal code (optional)"
          placeholder="560001"
          error={errors.postalCode?.message}
          {...register('postalCode')}
        />
        <Input
          label="Country code"
          placeholder="IN"
          maxLength={2}
          error={errors.country?.message}
          {...register('country')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Latitude (optional)"
          inputMode="decimal"
          placeholder="12.9716"
          hint="Used for proximity & delivery ETA."
          error={errors.lat?.message}
          {...register('lat')}
        />
        <Input
          label="Longitude (optional)"
          inputMode="decimal"
          placeholder="77.5946"
          hint="Optional; -180 to 180."
          error={errors.lng?.message}
          {...register('lng')}
        />
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-border-strong accent-primary"
          {...register('isDefault')}
        />
        Set as default delivery address
      </label>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        {secondaryAction}
        <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
