'use client';

import React from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  registerSchema,
  type RegisterInput,
} from '@markethub/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authApi, errorMessage } from '@/lib/api/auth';
import { AuthCard } from '@/components/features/common/auth-card';

const registerFormSchema = registerSchema.extend({
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'Passwords do not match.',
  path: ['confirmPassword'],
});

type RegisterFormValues = z.infer<typeof registerFormSchema>;

export default function RegisterPage() {
  const form = useForm<RegisterFormValues>({
    mode: 'onBlur',
    reValidateMode: 'onChange',
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
    },
  });

  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [created, setCreated] = React.useState(false);

  async function onSubmit(input: RegisterFormValues) {
    setError(null);
    setIsSubmitting(true);
    try {
      await authApi.register({
        fullName: input.fullName,
        email: input.email,
        password: input.password,
        ...(input.phone ? { phone: input.phone.trim() } : {}),
      });
      await authApi.requestEmailVerification({ email: input.email }).catch(
        () => undefined,
      );
      setCreated(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (created) {
    return (
      <AuthCard title="Check your email">
        <p className="text-sm">
          Account created. We sent a verification link to{' '}
          <span className="font-medium">{form.getValues('email')}</span>.
        </p>
        <p className="mt-4 text-sm">
          <Link
            className="underline text-primary hover:text-teal-800"
            href="/login"
          >
            Continue to sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create an account"
      description="Join MarketHub as a customer."
    >
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="register-name">Full name</Label>
          <Input
            id="register-name"
            aria-invalid={!!form.formState.errors.fullName}
            aria-describedby={form.formState.errors.fullName ? 'register-name-error' : undefined}
            {...form.register('fullName')}
            placeholder="Aisha Khan"
            autoComplete="name"
          />
          {form.formState.errors.fullName && (
            <p className="text-sm text-destructive" id="register-name-error">
              {form.formState.errors.fullName.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-email">Email</Label>
          <Input
            id="register-email"
            aria-invalid={!!form.formState.errors.email}
            aria-describedby={form.formState.errors.email ? 'register-email-error' : undefined}
            {...form.register('email')}
            placeholder="name@example.com"
            autoComplete="email"
          />
          {form.formState.errors.email && (
            <p className="text-sm text-destructive" id="register-email-error">
              {form.formState.errors.email.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-phone">Phone (optional)</Label>
          <Input
            id="register-phone"
            aria-invalid={!!form.formState.errors.phone}
            aria-describedby={form.formState.errors.phone ? 'register-phone-error' : undefined}
            {...form.register('phone')}
            placeholder="+92 300 1234567"
            autoComplete="tel"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-password">Password</Label>
          <Input
            id="register-password"
            aria-invalid={!!form.formState.errors.password}
            aria-describedby={form.formState.errors.password ? 'register-password-error' : undefined}
            type="password"
            {...form.register('password')}
            autoComplete="new-password"
          />
          <p id="register-password-hint" className="text-xs text-muted-foreground">Use at least 8 characters.</p>
          {form.formState.errors.password && (
            <p className="text-sm text-destructive" id="register-password-error" data-hint="register-password-hint">
              {form.formState.errors.password.message}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-confirm">Confirm password</Label>
          <Input
            id="register-confirm"
            aria-invalid={!!form.formState.errors.confirmPassword}
            aria-describedby={form.formState.errors.confirmPassword ? 'register-confirm-error' : undefined}
            type="password"
            {...form.register('confirmPassword')}
            autoComplete="new-password"
          />
          {form.formState.errors.confirmPassword && (
            <p className="text-sm text-destructive" id="register-confirm-error">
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
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-sm">
        Already have an account?{' '}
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