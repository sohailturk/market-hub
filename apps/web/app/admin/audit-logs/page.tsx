'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useSearchParams } from 'next/navigation';
import { apiRequest } from '@/lib/api/client';
import type { AuditLog, AuditLogResponse } from '@markethub/contracts';

function AdminAuditLogsContent() {
  const searchParams = useSearchParams();

  const cursor = searchParams.get('cursor') ?? undefined;
  const { data: response, isLoading } = useQuery({
    queryKey: ['adminAuditLogs', cursor],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      params.set('limit', '50');
      const res = await apiRequest<AuditLogResponse>(
        `/admin/audit-logs?${params.toString()}`,
        { refreshOn401: true },
      );
      return res;
    },
  });

  const logs: AuditLog[] = response?.items ?? [];
  const nextCursor = response?.nextCursor ?? null;

  if (isLoading) {
    return <div>Loading audit logs...</div>;
  }

  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold mb-4">Audit Logs</h1>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>ID</TableHead>
            <TableHead>Entity Type</TableHead>
            <TableHead>Entity ID</TableHead>
            <TableHead>From Status</TableHead>
            <TableHead>To Status</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>Actor ID</TableHead>
            <TableHead>Created At</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {logs.map((log: AuditLog) => (
            <TableRow key={log.id}>
              <TableCell>{log.id}</TableCell>
              <TableCell>{log.entityType}</TableCell>
              <TableCell>{log.entityId}</TableCell>
              <TableCell>{log.fromStatus || '-'}</TableCell>
              <TableCell>{log.toStatus || '-'}</TableCell>
              <TableCell>{log.reason || '-'}</TableCell>
              <TableCell>{log.actorId || '-'}</TableCell>
              <TableCell>{new Date(log.createdAt).toLocaleString()}</TableCell>
            </TableRow>
          ))}
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={8}>Loading...</TableCell>
            </TableRow>
          ) : logs.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className="text-center">No audit logs found</TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>

      {nextCursor && (
        <div className="mt-4 flex justify-center">
          <a
            href={`/admin/audit-logs?cursor=${nextCursor}`}
            className="inline-flex items-center justify-center rounded-lg border border-zinc-200 px-6 py-3 text-sm font-medium hover:bg-zinc-100"
          >
            Load more
          </a>
        </div>
      )}
    </div>
  );
}

export default function AdminAuditLogsPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <AdminAuditLogsContent />
    </Suspense>
  );
}