import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';

export interface OutboxEventInput {
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload?: Record<string, unknown>;
  traceContext?: Record<string, unknown>;
}

@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates an outbox event within the current transaction.
   * The event will be published by the outbox relay (M9 worker).
   */
  async createEvent(
    tx: Prisma.TransactionClient,
    input: OutboxEventInput,
  ): Promise<void> {
    await tx.outboxEvent.create({
      data: {
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        type: input.type,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        traceContext: (input.traceContext ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Creates an outbox event outside of a transaction (for rare cases where
   * the caller doesn't have a transaction). Prefer the transactional version.
   */
  async createEventStandalone(input: OutboxEventInput): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: {
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        type: input.type,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        traceContext: (input.traceContext ?? {}) as Prisma.InputJsonValue,
      },
    });
  }
}