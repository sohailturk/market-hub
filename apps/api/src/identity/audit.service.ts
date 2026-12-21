import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../platform/prisma.service';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  ip?: string;
}

/**
 * Writes append-only AuditLog rows. When given a transaction client the row
 * commits or rolls back with the business change it records.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  async record(
    client: Prisma.TransactionClient | PrismaService,
    entry: AuditEntry,
  ): Promise<void> {
    const requestId = this.cls.getId();
    await client.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        ...(entry.before !== undefined ? { before: entry.before } : {}),
        ...(entry.after !== undefined ? { after: entry.after } : {}),
        ip: entry.ip ?? (this.cls.get('ip') as string | null) ?? null,
        requestId: requestId ?? null,
      },
    });
  }
}
