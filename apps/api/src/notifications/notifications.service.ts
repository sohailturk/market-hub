import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TenantContextService } from '../merchants/tenant-context.service';

export interface NotificationEvent {
  type: string;
  payload: Record<string, unknown>;
}

export interface ResWriter {
  write(chunk: string): void;
  close(): void;
}

/**
 * Manages Server-Sent Events (SSE) client connections for real-time order
 * notifications. Clients connect via GET /api/v1/notifications/stream and
 * receive events scoped to their user/merchant.
 *
 * Connections are tracked in memory keyed by user id. When an order status
 * changes, the service broadcasts a notification event to the affected user
 * (and merchant members) so the UI can update without polling.
 */
@Injectable()
export class NotificationsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationsService.name);
  // userId -> set of response writers
  private readonly clients = new Map<string, Set<ResWriter>>();

  constructor(private readonly prisma: PrismaService, private readonly tenantContext: TenantContextService) {}

  onModuleInit() {}
  onModuleDestroy() {
    for (const writers of this.clients.values()) {
      for (const w of writers) w.close();
    }
    this.clients.clear();
  }

  /** Register an SSE writer for a user. Returns an unsubscribe function. */
  subscribe(userId: string, writer: ResWriter): () => void {
    let writers = this.clients.get(userId);
    if (!writers) {
      writers = new Set();
      this.clients.set(userId, writers);
    }
    writers.add(writer);
    return () => {
      writers.delete(writer);
      if (writers.size === 0) this.clients.delete(userId);
    };
  }

  /** Broadcast an event to all writers subscribed by a user id. */
  notifyUser(userId: string, event: NotificationEvent) {
    const writers = this.clients.get(userId);
    if (!writers) return;
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const w of writers) {
      try {
        w.write(data);
      } catch {
        // Dead writer; let the client clean it up on next heartbeat/error.
      }
    }
  }

  /** Broadcast an event to a merchant's owner + staff members. */
  notifyMerchant(
    merchantId: string,
    event: NotificationEvent,
    memberUserIds: string[],
  ) {
    for (const userId of memberUserIds) {
      this.notifyUser(userId, event);
    }
  }

  /** List notifications for the current user with cursor pagination. */
  async listNotifications(
    userId: string,
    query: { cursor?: string; limit: number; unreadOnly?: boolean },
  ): Promise<{ items: any[]; nextCursor: string | null }> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const { cursor, limit, unreadOnly } = query;
      const where: Prisma.NotificationWhereInput = { userId };
      if (unreadOnly) where.readAt = null;
      if (cursor) where.id = { lt: cursor };

      const take = limit + 1;
      const rows = await tx.notification.findMany({
        where,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const items = rows.slice(0, limit);
      return {
        items,
        nextCursor: rows.length > limit ? items[items.length - 1]!.id : null,
      };
    });
  }

  /** Mark notifications as read for the current user. */
  async markNotificationsRead(
    userId: string,
    notificationIds: string[],
  ): Promise<number> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const result = await tx.notification.updateMany({
        where: {
          id: { in: notificationIds },
          userId,
          readAt: null,
        },
        data: { readAt: new Date() },
      });
      return result.count;
    });
  }

  /** Delete notifications for the current user. */
  async deleteNotifications(
    userId: string,
    notificationIds: string[],
  ): Promise<number> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const result = await tx.notification.deleteMany({
        where: {
          id: { in: notificationIds },
          userId,
        },
      });
      return result.count;
    });
  }

  /** Create a notification for a user (used by worker). */
  async createNotification(
    userId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.tenantContext.withUserContext(userId, false, async (tx) => {
      await tx.notification.create({
        data: {
          userId,
          type,
          payload: payload as Prisma.InputJsonValue,
        },
      });
    });
  }
}
