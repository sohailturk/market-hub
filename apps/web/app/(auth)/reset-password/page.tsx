'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authApi, errorMessage } from '@/lib/api/auth';
import { AuthCard } from '@/components/features/common/auth-card';

// Define schemas locally since contracts don't export the base schemas
const passwordSchema = z.string().min(8).max(128);
const opaqueTokenSchema = z.string().min(16).max(512);

const resetPasswordFormSchema = z.object({
  newPassword: passwordSchema,
  confirmPassword: z.string(),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
});

type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

export default function ResetPasswordPage() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const form = useForm<ResetPasswordFormValues>({
    mode: 'onBlur',
    reValidateMode: 'onChange',
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function onSubmit(input: ResetPasswordFormValues) {
    setError(null);
    if (!token) {
      setError('This reset link is missing a token.');
      return;
    }
    setIsSubmitting(true);
    try {
      await authApi.resetPassword({
        token,
        newPassword: input.newPassword,
      });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (done) {
    return (
      <AuthCard title="Password reset">
        <p className="text-sm" role="status">
          Your password has been reset. You can now sign in with your new
          password.
        </p>
        <p className="mt-4 text-sm">
          <Link
            className="underline text-primary hover:text-teal-800"
            href="/login"
          >
            Sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset password">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="reset-password">New password</Label>
          <Input
            id="reset-password"
            aria-invalid={!!form.formState.errors.newPassword}
            aria-describedby={form.formState.errors.newPassword ? 'reset-password-error' : undefined}
            type="password"
            {...form.register('newPassword')}
            autoComplete="new-password"
          />
          <p id="reset-password-hint" className="text-xs text-muted-foreground">Use at least 8 characters.</p>
          {form.formState.errors.newPassword && (
            <p className="text-sm text-destructive" id="reset-password-error" data-hint="reset-password-hint">
              {form.formState.errors.newPassword.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="reset-confirm">Confirm new password</Label>
          <Input
            id="reset-confirm"
            aria-invalid={!!form.formState.errors.confirmPassword}
            aria-describedby={form.formState.errors.confirmPassword ? 'reset-confirm-error' : undefined}
            type="password"
            {...form.register('confirmPassword')}
            autoComplete="new-password"
          />
          {form.formState.errors.confirmPassword && (
            <p className="text-sm text-destructive" id="reset-confirm-error">
              {form.formState.errors.confirmPassword.message}
            </p>
          )}
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Resetting…' : 'Reset password'}
        </Button>
      </form>
      <p className="mt-6 text-sm">
        <Link
          className="underline text-primary hover:text-teal-800"
          href="/login"
        >
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}