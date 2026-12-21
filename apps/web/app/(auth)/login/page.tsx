'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@markethub/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authApi, errorMessage } from '@/lib/api/auth';
import { cartApi } from '@/lib/api/cart';
import { useGuestTokenStore } from '@/stores/guest-token-store';

function safeNextPath(raw: string | null): string {
  if (!raw) return '/account';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/account';
  return raw;
}
import { AuthCard } from '@/components/features/common/auth-card';

export default function LoginPage() {
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));

  const form = useForm<LoginInput>({
    mode: 'onBlur',
    reValidateMode: 'onChange',
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function onSubmit(input: LoginInput) {
    setError(null);
    setIsSubmitting(true);
    try {
      await authApi.login(input);
      // Merge any guest cart into the authenticated user's cart (best effort).
      // Read the token through the persisted store rather than parsing raw
      // localStorage directly (the persisted value wraps the token in JSON).
      try {
        const guestStore = useGuestTokenStore.getState();
        const guestToken = guestStore.getToken();
        if (guestToken) {
          await cartApi.mergeCart({ guestToken });
          guestStore.clearToken();
        }
      } catch {
        // Guest merge is best-effort; the user cart remains authoritative.
      }
      window.location.replace(next);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthCard
      title="Sign in"
      description="Enter your email and password below."
    >
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="login-email">Email</Label>
          <Input
            id="login-email" aria-invalid={!!form.formState.errors.email} aria-describedby={form.formState.errors.email ? 'login-email-error' : undefined}
            {...form.register('email')}
            placeholder="name@example.com"
            autoComplete="email"
          />
          {form.formState.errors.email && (
            <p className="text-sm text-destructive" id="login-email-error">
              {form.formState.errors.email.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="login-password">Password</Label>
          <Input
            id="login-password" aria-invalid={!!form.formState.errors.password} aria-describedby={form.formState.errors.password ? 'login-password-error' : undefined}
            type="password"
            {...form.register('password')}
            autoComplete="current-password"
          />
          {form.formState.errors.password && (
            <p className="text-sm text-destructive" id="login-password-error" data-hint="login-password-hint">
              {form.formState.errors.password.message}
            </p>
          )}
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-sm">
        <Link
          className="underline text-primary hover:text-teal-800"
          href="/forgot-password"
        >
          Forgot password?
        </Link>
        {' '}
        and{' '}
        <Link
          className="underline text-primary hover:text-teal-800"
          href="/register"
        >
          create an account
        </Link>
      </p>
    </AuthCard>
  );
}
