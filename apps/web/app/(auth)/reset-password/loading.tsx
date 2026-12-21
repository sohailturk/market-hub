import { Skeleton } from '@/components/ui/skeleton';

export default function ResetPasswordLoading() {
  return (
    <div className="mx-auto w-full max-w-md p-6 py-12">
      <div className="rounded-lg border bg-card p-6">
        <Skeleton className="h-8 w-32 mb-4" />
        <Skeleton className="h-4 w-full mb-2" />
        <Skeleton className="h-4 w-full mb-2" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </div>
  );
}
