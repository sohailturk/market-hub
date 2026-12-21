import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-12 text-center">
      <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">
        Page not found
      </h1>
      <p className="mt-4 text-lg text-muted-foreground max-w-prose mx-auto">
        We could not find the page you are looking for.
      </p>
      <div className="mt-10 flex justify-center">
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          Go home
        </Link>
      </div>
    </main>
  );
}
