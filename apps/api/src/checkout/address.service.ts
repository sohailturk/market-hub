import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TenantContextService } from '../merchants/tenant-context.service';
import type {
  AddressResponse,
  CreateAddressInput,
  UpdateAddressInput,
} from '@markethub/contracts';
import { presentAddress } from './checkout-presenter';

/**
 * Customer-owned shipping addresses (M7). Every operation is scoped to the
 * authenticated customer; another customer's address reads as not found
 * (application scope and the address_owner RLS policy agree).
 *
 * At most one address per user may be the default. The database enforces
 * this with a partial unique index; the service unsets the previous default
 * first so switching defaults never trips that index.
 */
@Injectable()
export class AddressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async list(userId: string): Promise<AddressResponse[]> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const rows = await tx.address.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
      return rows.map(presentAddress);
    });
  }

  async create(
    userId: string,
    input: CreateAddressInput,
  ): Promise<AddressResponse> {
    const created = await this.prisma.$transaction(async (tx) => {
      await this.setTxUserContext(tx, userId);
      if (input.isDefault) {
        await tx.address.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.address.create({
        data: {
          userId,
          label: input.label ?? null,
          recipientName: input.recipientName,
          phone: input.phone,
          line1: input.line1,
          line2: input.line2 ?? null,
          city: input.city,
          province: input.province,
          postalCode: input.postalCode ?? null,
          country: input.country,
          isDefault: input.isDefault,
        },
      });
    });
    return presentAddress(created);
  }

  async get(userId: string, id: string): Promise<AddressResponse> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const row = await tx.address.findFirst({ where: { id, userId } });
      if (!row) {
        throw new NotFoundException('Address not found');
      }
      return presentAddress(row);
    });
  }

  async update(
    userId: string,
    id: string,
    input: UpdateAddressInput,
  ): Promise<AddressResponse> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.setTxUserContext(tx, userId);
      const existing = await tx.address.findFirst({
        where: { id, userId },
      });
      if (!existing) {
        throw new NotFoundException('Address not found');
      }
      if (input.isDefault === true) {
        await tx.address.updateMany({
          where: { userId, isDefault: true, NOT: { id } },
          data: { isDefault: false },
        });
      }
      const data: Record<string, unknown> = {};
      if (input.label !== undefined) data.label = input.label;
      if (input.recipientName !== undefined) data.recipientName = input.recipientName;
      if (input.phone !== undefined) data.phone = input.phone;
      if (input.line1 !== undefined) data.line1 = input.line1;
      if (input.line2 !== undefined) data.line2 = input.line2;
      if (input.city !== undefined) data.city = input.city;
      if (input.province !== undefined) data.province = input.province;
      if (input.postalCode !== undefined) data.postalCode = input.postalCode;
      if (input.country !== undefined) data.country = input.country;
      if (input.isDefault !== undefined) data.isDefault = input.isDefault;
      return tx.address.update({ where: { id }, data: data as Prisma.AddressUpdateInput });
    });
    return presentAddress(updated);
  }

  async remove(userId: string, id: string): Promise<{ deleted: true }> {
    return this.tenantContext.withUserContext(userId, false, async (tx) => {
      const existing = await tx.address.findFirst({ where: { id, userId } });
      if (!existing) {
        throw new NotFoundException('Address not found');
      }
      await tx.address.delete({ where: { id } });
      return { deleted: true } as const;
    });
  }

  private async setTxUserContext(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_user_id', $1, true)",
      userId,
    );
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.is_admin', 'false', true)",
    );
    await tx.$executeRawUnsafe(
      "SELECT set_config('app.current_merchant_id', '', true)",
    );
  }
}
