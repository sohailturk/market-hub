'use client';

import React from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { verifyEmailRequestSchema } from '@markethub/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authApi, errorMessage } from '@/lib/api/auth';
import { AuthCard } from '@/components/features/common/auth-card';

export default function VerifyEmailPage() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [verified, setVerified] = React.useState(false);
  const [verifyError, setVerifyError] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState(false);

  const [resendMessage, setResendMessage] = React.useState<string | null>(null);
  const [resendError, setResendError] = React.useState<string | null>(null);
  const [resending, setResending] = React.useState(false);

  const resendForm = useForm<{ email: string }>({
    resolver: zodResolver(verifyEmailRequestSchema),
    defaultValues: { email: '' },
  });

  async function onVerify() {
    setVerifyError(null);
    if (!token) {
      setVerifyError('This verification link is missing a token.');
      return;
    }
    setVerifying(true);
    try {
      await authApi.verifyEmail({ token });
      setVerified(true);
    } catch (err) {
      setVerifyError(errorMessage(err));
    } finally {
      setVerifying(false);
    }
  }

  async function onResend(input: { email: string }) {
    setResendError(null);
    setResendMessage(null);
    setResending(true);
    try {
      await authApi.requestEmailVerification({ email: input.email });
      setResendMessage(
        'If the account exists and is not verified, a new verification email has been sent.',
      );
    } catch (err) {
      setResendError(errorMessage(err));
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthCard title="Verify email">
      {verified ? (
        <p className="text-sm" role="status">
          Your email address is verified.
        </p>
      ) : token ? (
        <div className="space-y-4">
          <p className="text-sm">Continue to confirm your email address.</p>
          {verifyError && (
            <p className="text-sm text-destructive" role="alert">
              {verifyError}
            </p>
          )}
          <Button
            type="button"
            onClick={onVerify}
            disabled={verifying}
          >
            {verifying ? 'Verifying…' : 'Verify email address'}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-destructive" role="alert">
          This verification link is missing a token.
        </p>
      )}

      {!verified && (
        <>
          <hr className="border-zinc-200 my-8" />
          <div className="space-y-4">
            <h2 className="mb-3 text-sm font-medium">Need a new verification email?</h2>
            <form
              onSubmit={resendForm.handleSubmit(onResend)}
              className="space-y-4"
            >
              <div className="space-y-2">
                <Label htmlFor="verify-email-address">Email</Label>
                <Input
                  id="verify-email-address"
                  {...resendForm.register('email')}
                  autoComplete="email"
                />
                {resendForm.formState.errors.email && (
                  <p className="text-sm text-destructive" id="verify-email-error">
                    {resendForm.formState.errors.email.message}
                  </p>
                )}
              </div>
              {resendError && (
                <p className="text-sm text-destructive" role="alert">
                  {resendError}
                </p>
              )}
              {resendMessage && (
                <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3" role="status">
                  {resendMessage}
                </p>
              )}
              <Button type="submit" disabled={resending}>
                {resending ? 'Sending…' : 'Resend verification email'}
              </Button>
            </form>
          </div>
          <p className="mt-4 text-sm">
            <Link
              className="underline text-primary hover:text-teal-800"
              href="/login"
            >
              Back to sign in
            </Link>
          </p>
        </>
      )}
    </AuthCard>
  );
}