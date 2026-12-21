'use client';

import React from 'react';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTransition } from 'react';
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from '@markethub/contracts';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest, errorMessage } from '@/lib/api/client';

type ProductStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

const STATUS_LABELS: Record<ProductStatus, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Active',
  ARCHIVED: 'Archived',
};

// Approved product transitions (AGENTS.md §10): DRAFT -> ACTIVE, and
// ACTIVE <-> ARCHIVED. New products can only be created as DRAFT.
const EDITABLE_STATUSES: Record<ProductStatus, ProductStatus[]> = {
  DRAFT: ['DRAFT', 'ACTIVE'],
  ACTIVE: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: ['ARCHIVED', 'ACTIVE'],
};

interface ProductFormProps {
  mode: 'create' | 'edit';
  productId?: string;
  merchantId: string;
  initialData?: {
    title: string;
    slug: string;
    description: string | null;
    categoryId: string | null;
    status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  };
  onSuccess: () => void;
}

export function ProductForm({
  mode,
  productId,
  merchantId,
  initialData,
  onSuccess,
}: ProductFormProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const schema = mode === 'create' ? createProductSchema : updateProductSchema;
  const statusOptions: ProductStatus[] =
    mode === 'create'
      ? ['DRAFT']
      : EDITABLE_STATUSES[initialData?.status ?? 'DRAFT'];

  const form = useForm<CreateProductInput | UpdateProductInput>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: initialData?.title ?? '',
      slug: initialData?.slug ?? '',
      description: initialData?.description ?? '',
      categoryId: initialData?.categoryId ?? undefined,
      status: initialData?.status ?? 'DRAFT',
      ...(mode === 'create' ? { merchantId } : {}),
    },
  });

  async function onSubmit(values: CreateProductInput | UpdateProductInput) {
    setError(null);
    startTransition(async () => {
      const body = mode === 'create' ? (values as CreateProductInput) : values;
      try {
        await apiRequest(
          mode === 'create'
            ? '/catalog/products'
            : `/catalog/products/${productId}`,
          {
            method: mode === 'create' ? 'POST' : 'PATCH',
            body,
            refreshOn401: true,
          },
        );
        onSuccess();
      } catch (err) {
        setError(errorMessage(err));
      }
    });
  }

  return (
    <FormProvider {...form}>
      <Form {...form} onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        <FormField
          control={form.control}
          name="title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Product title</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  placeholder="e.g. Running Shoes"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="slug"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Slug</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  placeholder="e.g. running-shoes"
                />
              </FormControl>
              <FormMessage />
              <p className="text-xs text-muted-foreground">
                Lowercase alphanumeric with hyphens only.
              </p>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Description</FormLabel>
              <FormControl>
                <Textarea
                  {...field}
                  value={field.value ?? ''}
                  onChange={(e) => field.onChange(e.target.value)}
                  placeholder="Describe the product"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="status"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Status</FormLabel>
              <FormControl>
                <select
                  {...field}
                  className="h-10 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm"
                >
                  {statusOptions.map((value) => (
                    <option key={value} value={value}>
                      {STATUS_LABELS[value]}
                    </option>
                  ))}
                </select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onSuccess}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Saving…' : mode === 'create' ? 'Create product' : 'Save changes'}
          </Button>
        </div>
      </Form>
    </FormProvider>
  );
}