import Link from 'next/link';
import type { ReactNode } from 'react';

export function AuthShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-md px-6 py-12">
      <div className="rounded-lg border border-neutral-300 p-6 shadow-sm dark:border-neutral-700">
        <h1 className="mb-6 text-2xl font-semibold">{title}</h1>
        {children}
      </div>
      <p className="mt-4 text-center text-sm">
        <Link className="underline" href="/">
          Back to MarketHub
        </Link>
      </p>
    </main>
  );
}

export const inputClass =
  'mt-1 w-full rounded border border-neutral-300 bg-transparent px-3 py-2 dark:border-neutral-700';

export const labelClass = 'block text-sm font-medium';

export const buttonClass =
  'w-full rounded bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-60 dark:bg-white dark:text-neutral-900';

export const alertClass =
  'mt-4 rounded border border-red-400 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100';

export const successClass =
  'mt-4 rounded border border-green-500 bg-green-50 p-3 text-sm text-green-900 dark:bg-green-950 dark:text-green-100';
