'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createAddressSchema,
  type AddressResponse,
  type CreateAddressInput,
} from '@markethub/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCreateAddress } from '@/lib/query/hooks/checkout';
import { ApiError } from '@/lib/api/errors';
import { errorMessage } from '@/lib/api/client';

export interface AddressFormProps {
  /** Called with the saved address so the caller can select it. */
  onCreated: (address: AddressResponse) => void;
  onCancel?: () => void;
}

type FormField = keyof CreateAddressInput;

const FIELDS: Array<{
  name: FormField;
  label: string;
  autoComplete?: string;
  required?: boolean;
}> = [
  { name: 'recipientName', label: 'Recipient name', autoComplete: 'name', required: true },
  { name: 'phone', label: 'Phone', autoComplete: 'tel', required: true },
  { name: 'line1', label: 'Street address', autoComplete: 'street-address', required: true },
  { name: 'line2', label: 'Apartment, suite, etc. (optional)', autoComplete: 'address-line2' },
  { name: 'city', label: 'City', autoComplete: 'address-level2', required: true },
  { name: 'province', label: 'Province', autoComplete: 'address-level1', required: true },
  { name: 'postalCode', label: 'Postal code (optional)', autoComplete: 'postal-code' },
  { name: 'country', label: 'Country', autoComplete: 'country', required: true },
  { name: 'label', label: 'Label (optional)', autoComplete: 'off' },
];

/**
 * New-address form for checkout. Validates with the shared zod schema,
 * maps server field errors inline, and keeps input when the save fails.
 */
export function AddressForm({ onCreated, onCancel }: AddressFormProps) {
  const createAddress = useCreateAddress();
  const [formError, setFormError] = React.useState<string | null>(null);

  const form = useForm<CreateAddressInput>({
    resolver: zodResolver(createAddressSchema),
    defaultValues: { country: 'PK', isDefault: false },
    mode: 'onBlur',
    reValidateMode: 'onChange',
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;

  async function onSubmit(input: CreateAddressInput) {
    setFormError(null);
    try {
      const { address } = await createAddress.mutateAsync(input);
      onCreated(address);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (messages?.[0]) {
            setError(field as FormField, { message: messages[0] });
          }
        }
      } else {
        setFormError(errorMessage(err));
      }
    }
  }

  const pending = createAddress.isPending;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      {FIELDS.map((field) => {
        const error = errors[field.name];
        const inputId = `address-${field.name}`;
        return (
          <div key={field.name} className="space-y-2">
            <Label htmlFor={inputId}>
              {field.label}
              {field.required ? ' *' : ''}
            </Label>
            <Input
              id={inputId}
              autoComplete={field.autoComplete}
              aria-invalid={!!error}
              aria-describedby={error ? `${inputId}-error` : undefined}
              {...register(field.name)}
            />
            {error && (
              <p
                className="text-sm text-destructive"
                id={`${inputId}-error`}
                role="alert"
              >
                {error.message}
              </p>
            )}
          </div>
        );
      })}

      <div className="flex items-center gap-2">
        <input
          id="address-is-default"
          type="checkbox"
          className="h-4 w-4 rounded border-zinc-300 accent-teal-700"
          {...register('isDefault')}
        />
        <Label htmlFor="address-is-default">
          Use as my default shipping address
        </Label>
      </div>

      {formError && (
        <p className="text-sm text-destructive" role="alert">
          {formError}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? 'Saving…' : 'Save address'}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={pending}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
