'use client';

import React from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema } from '@markethub/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authApi, errorMessage } from '@/lib/api/auth';
import { AuthCard } from '@/components/features/common/auth-card';

export default function ForgotPasswordPage() {
  const form = useForm<{ email: string }>({
    mode: 'onBlur',
    reValidateMode: 'onChange',
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function onSubmit(input: { email: string }) {
    setError(null);
    setIsSubmitting(true);
    try {
      await authApi.forgotPassword(input);
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (sent) {
    return (
      <AuthCard title="Check your email">
        <p className="text-sm" role="status">
          If an account exists for that email, we sent a password reset link.
        </p>
        <p className="mt-4 text-sm">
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

  return (
    <AuthCard title="Forgot password">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="forgot-email">Email</Label>
          <Input
            id="forgot-email" aria-invalid={!!form.formState.errors.email} aria-describedby={form.formState.errors.email ? 'forgot-email-error' : undefined}
            {...form.register('email')}
            placeholder="name@example.com"
            autoComplete="email"
          />
          {form.formState.errors.email && (
            <p className="text-sm text-destructive" id="forgot-email-error">
              {form.formState.errors.email.message}
            </p>
          )}
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Sending…' : 'Send reset link'}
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
