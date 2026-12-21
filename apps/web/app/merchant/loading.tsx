export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10" aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded bg-muted mb-6" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
      </div>
    </div>
  );
}
