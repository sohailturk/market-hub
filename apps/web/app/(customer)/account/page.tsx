import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { serverApiRequest } from '@/lib/api/server';
import type { AuthSession } from '@markethub/contracts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SignOutButton } from '@/components/features/account/sign-out-button';
import { ResendVerification } from '@/components/features/account/resend-verification';

async function getAccount(): Promise<AuthSession | null> {
  try {
    return await serverApiRequest<AuthSession>('/auth/me');
  } catch (err) {
    const e = err as { status?: number } | undefined;
    if (e?.status === 401) {
      redirect('/login');
    }
    return null;
  }
}

export default async function AccountPage() {
  const session = await getAccount();

  if (!session) {
    redirect('/login');
  }

  const user = session.user;

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Your account</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Full name</span>
              <p className="text-base font-medium">{user.fullName}</p>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Email</span>
              <p className="text-base font-medium">{user.email}</p>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Phone</span>
              <p className="text-base font-medium">
                {user.phone ?? '—'}
              </p>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Platform role</span>
              <Badge variant="secondary">{user.platformRole === 'ADMIN' ? 'Administrator' : 'Customer'}</Badge>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Email status</span>
              <p className="text-base font-medium">
                {user.emailVerifiedAt ? 'Verified' : 'Not verified'}
              </p>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground">Status</span>
              <Badge variant="secondary">{user.status === 'ACTIVE' ? 'Active' : 'Check your email for details'}</Badge>
            </div>
          </div>

          {!user.emailVerifiedAt && (
            <div className="border-t border-zinc-200 pt-6">
              <h2 className="text-sm font-medium mb-3">Verify email</h2>
              <p className="text-sm text-muted-foreground mb-3">
                Resend the verification email to confirm your address.
              </p>
              <ResendVerification email={user.email} />
            </div>
          )}

          <div className="flex items-center gap-3">
            <Link
              href="/orders"
              className="inline-flex items-center justify-center rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              My orders
            </Link>
            <Link
              href="/account/addresses"
              className="inline-flex items-center justify-center rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              My addresses
            </Link>
            <Link
              href="/forgot-password"
              className="inline-flex items-center justify-center rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Change password
            </Link>
            <SignOutButton />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

