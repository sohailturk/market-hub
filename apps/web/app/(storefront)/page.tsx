import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-12">
      <section className="text-center py-16">
        <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">
          MarketHub
        </h1>
        <p className="mt-4 text-lg text-muted-foreground max-w-prose mx-auto">
          The multi-vendor marketplace. Browse products from independent shops.
        </p>
        <div className="mt-10 flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/products"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-sm hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Browse products
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white px-6 py-3 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Sign in
          </Link>
        </div>
      </section>
    </main>
  );
}
