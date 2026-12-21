'use client';

import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createMerchantSchema, type CreateMerchantInput } from '@markethub/contracts';
import { merchantApi } from '@/lib/api/merchant';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export function ApplyMerchantForm() {
  const form = useForm<CreateMerchantInput>({
    resolver: zodResolver(createMerchantSchema),
    defaultValues: {
      slug: '',
      name: '',
      description: '',
      contactEmail: '',
      contactPhone: '',
    },
  });

  const [status, setStatus] = React.useState<'idle' | 'submitting' | 'success' | 'error'>(
    'idle',
  );
  const [error, setError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = form;

  async function onSubmit(input: CreateMerchantInput) {
    setStatus('submitting');
    setError(null);
    try {
      await merchantApi.createMerchant(input);
      setStatus('success');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to submit merchant application.',
      );
      setStatus('error');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Apply to become a merchant</CardTitle>
      </CardHeader>
      <CardContent>
        {status === 'success' && (
          <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-4 text-emerald-700 text-sm mb-6">
            Your merchant application has been submitted. An admin will review it
            shortly. You can track it from your merchant dashboard.
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive mb-6" role="alert">
            {error}
          </p>
        )}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1">
            <Label>Shop slug</Label>
            <Input
              {...register('slug')}
              className={cn('h-10', errors.slug && 'border-destructive')}
              placeholder="e.g. my-shop"
            />
            {errors.slug && (
              <p className="text-sm text-destructive">{errors.slug.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Shop name</Label>
            <Input
              {...register('name')}
              className={cn('h-10', errors.name && 'border-destructive')}
              placeholder="e.g. My Shop"
            />
            {errors.name && (
              <p className="text-sm text-destructive">{errors.name.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Description</Label>
            <Textarea
              {...register('description')}
              placeholder="What does your shop sell?"
            />
            {errors.description && (
              <p className="text-sm text-destructive">{errors.description.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Contact email</Label>
            <Input
              {...register('contactEmail')}
              className={cn('h-10', errors.contactEmail && 'border-destructive')}
              type="email"
            />
            {errors.contactEmail && (
              <p className="text-sm text-destructive">{errors.contactEmail.message}</p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Contact phone</Label>
            <Input
              {...register('contactPhone')}
              className={cn('h-10', errors.contactPhone && 'border-destructive')}
              placeholder="+923001234567"
            />
            {errors.contactPhone && (
              <p className="text-sm text-destructive">{errors.contactPhone.message}</p>
            )}
          </div>
          <Button type="submit" disabled={status === 'submitting'}>
            {status === 'submitting' ? 'Submitting…' : 'Apply'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
