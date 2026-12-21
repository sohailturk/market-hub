import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import {
  CreateMerchantInput,
  UpdateMerchantInput,
  ReviewMerchantInput,
  AddMerchantMemberInput,
  UpdateMerchantMemberInput,
} from '@markethub/contracts';
import { ClsService } from 'nestjs-cls';
import { TenantContextService } from './tenant-context.service';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

@Injectable()
export class MerchantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly cls: ClsService,
  ) {}

  async createMerchant(
    userId: string,
    input: CreateMerchantInput,
  ) {
    // A user may belong to multiple merchants (multi-shop); there is no
    // single-membership restriction here. The merchant is created in the
    // caller's context and the caller becomes its OWNER.
    // Use admin context for the INSERT because RLS WITH CHECK on Merchant
    // requires current_merchant_id = id, which is impossible for a new merchant.
    // The service validates the caller's identity before this point.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', $1, true)",
        userId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.is_admin', 'true', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_merchant_id', '', true)",
      );

      let created;
      try {
        created = await tx.merchant.create({
          data: {
            slug: input.slug,
            name: input.name,
            description: input.description ?? null,
            contactEmail: input.contactEmail,
            contactPhone: input.contactPhone,
            status: 'PENDING',
          },
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ConflictException('A merchant with this slug already exists');
        }
        throw error;
      }

      // Create the initial OWNER membership. Use admin context because
      // RLS WITH CHECK on MerchantMember requires user_id = current_user_id,
      // but we're creating a membership for the caller (userId = current_user_id).
      // This is safe because the service validates the caller owns this action.
      try {
        await tx.merchantMember.create({
          data: {
            merchantId: created.id,
            userId,
            role: 'OWNER',
          },
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ConflictException('User already has a membership in this merchant');
        }
        throw error;
      }

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'MERCHANT_APPLICATION_SUBMITTED',
          entityType: 'Merchant',
          entityId: created.id,
          ip: (this.cls.get('ip') as string | null) ?? null,
          requestId: this.cls.getId() ?? null,
        },
      });

      return created;
    });
  }

  async getMerchant(id: string, userId: string, platformRole: string) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const merchant = await tx.merchant.findUnique({ where: { id } });
        if (!merchant) {
          throw new NotFoundException('Merchant not found');
        }

        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: id, userId },
          });
          if (!member) {
            throw new ForbiddenException('Access denied');
          }
        }

        return merchant;
      },
    );
  }

  async listMerchantsForUser(userId: string, platformRole: string) {
    // /merchants/me means "my memberships" only; admin-wide listing lives on
    // GET /merchants (issue #54) so the contract is never overloaded.
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const members = await tx.merchantMember.findMany({
          where: { userId },
          include: { merchant: true },
        });
        return members.map((m) => m.merchant);
      },
    );
  }

  async listAllMerchantsForAdmin(userId: string) {
    return this.tenantContext.withUserContext(userId, true, async (tx) => {
      return tx.merchant.findMany({ orderBy: { createdAt: 'desc' } });
    });
  }

  async updateMerchant(
    id: string,
    userId: string,
    platformRole: string,
    input: UpdateMerchantInput,
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const merchant = await tx.merchant.findUnique({
          where: { id },
        });
        if (!merchant) {
          throw new NotFoundException('Merchant not found');
        }

        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: id, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Only merchant owners can update merchant details');
          }
        }

        // Pin the verified merchant scope for the merchant write (RLS with
        // check requires current_merchant_id = id or admin).
        await this.tenantContext.setMerchantContextInTx(tx, id);

        // Partial-update semantics: only fields explicitly sent are changed;
        // an omitted `description` is preserved (not erased to NULL).
        const data: Record<string, unknown> = {};
        if (input.name !== undefined) data.name = input.name;
        if (input.description !== undefined) data.description = input.description;
        if (input.contactEmail !== undefined) data.contactEmail = input.contactEmail;
        if (input.contactPhone !== undefined) data.contactPhone = input.contactPhone;

        return tx.merchant.update({
          where: { id },
          data: data as Prisma.MerchantUpdateInput,
        });
      },
    );
  }

  async reviewMerchant(
    adminId: string,
    merchantId: string,
    input: ReviewMerchantInput,
  ) {
    return this.tenantContext.withUserContext(adminId, true, async (tx) => {
      const merchant = await tx.merchant.findUnique({
        where: { id: merchantId },
      });
      if (!merchant) {
        throw new NotFoundException('Merchant not found');
      }

      const legalTransitions: Record<string, string[]> = {
        PENDING: ['APPROVED', 'REJECTED'],
        APPROVED: ['SUSPENDED'],
        SUSPENDED: ['APPROVED'],
        REJECTED: [],
      };

      const allowed = legalTransitions[merchant.status] ?? [];
      if (!allowed.includes(input.status)) {
        throw new BadRequestException(
          `Illegal transition from ${merchant.status} to ${input.status}`,
        );
      }

      // A rejection must carry an auditable reason.
      if (input.status === 'REJECTED' && (!input.rejectionReason || input.rejectionReason.trim().length === 0)) {
        throw new BadRequestException('A rejection reason is required when rejecting a merchant');
      }

      const updated = await tx.merchant.update({
        where: { id: merchantId },
        data: {
          status: input.status,
          reviewedBy: adminId,
          reviewedAt: new Date(),
          rejectionReason:
            input.status === 'REJECTED' ? input.rejectionReason ?? null : merchant.rejectionReason,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: `MERCHANT_${input.status}`,
          entityType: 'Merchant',
          entityId: merchantId,
          ip: (this.cls.get('ip') as string | null) ?? null,
          requestId: this.cls.getId() ?? null,
        },
      });

      return updated;
    });
  }

  /**
   * Runs member-management work in one transaction. The actor is first visible
   * under user-scoped RLS (for merchant/own-membership checks), then the
   * transaction is elevated to admin only after the actor is authorized so
   * target-member reads/writes and owner counts work under MerchantMember RLS.
   */
  private async withMemberManagementContext<T>(
    actorId: string,
    platformRole: string,
    operation: (
      tx: Prisma.TransactionClient,
      elevateToAdmin: () => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_user_id', $1, true)",
        actorId,
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.current_merchant_id', '', true)",
      );
      await tx.$executeRawUnsafe(
        "SELECT set_config('app.is_admin', $1, true)",
        platformRole === 'ADMIN' ? 'true' : 'false',
      );
      const elevateToAdmin = async () => {
        if (platformRole !== 'ADMIN') {
          await tx.$executeRawUnsafe(
            "SELECT set_config('app.is_admin', 'true', true)",
          );
        }
      };
      return operation(tx, elevateToAdmin);
    });
  }

  async addMerchantMember(
    merchantId: string,
    actorId: string,
    platformRole: string,
    input: AddMerchantMemberInput,
  ) {
    return this.withMemberManagementContext(
      actorId,
      platformRole,
      async (tx, elevateToAdmin) => {
        const merchant = await tx.merchant.findUnique({
          where: { id: merchantId },
        });
        if (!merchant) {
          throw new NotFoundException('Merchant not found');
        }

        if (platformRole !== 'ADMIN') {
          const actorMember = await tx.merchantMember.findFirst({
            where: { merchantId, userId: actorId, role: 'OWNER' },
          });
          if (!actorMember) {
            throw new ForbiddenException('Only merchant owners can add members');
          }
        }

        await elevateToAdmin();

        // The target user must exist before the FK insert (avoid a 500).
        const targetUser = await tx.user.findUnique({
          where: { id: input.userId },
          select: { id: true },
        });
        if (!targetUser) {
          throw new NotFoundException('Target user not found');
        }

        const existing = await tx.merchantMember.findFirst({
          where: { merchantId, userId: input.userId },
        });
        if (existing) {
          throw new ConflictException('User is already a member of this merchant');
        }

        return tx.merchantMember.create({
          data: {
            merchantId,
            userId: input.userId,
            role: input.role,
          },
        });
      },
    );
  }

  async updateMerchantMember(
    merchantId: string,
    memberId: string,
    actorId: string,
    platformRole: string,
    input: UpdateMerchantMemberInput,
  ) {
    return this.withMemberManagementContext(
      actorId,
      platformRole,
      async (tx, elevateToAdmin) => {
        if (platformRole !== 'ADMIN') {
          const merchant = await tx.merchant.findUnique({
            where: { id: merchantId },
          });
          if (!merchant) {
            throw new NotFoundException('Merchant not found');
          }
          const actorMember = await tx.merchantMember.findFirst({
            where: { merchantId, userId: actorId, role: 'OWNER' },
          });
          if (!actorMember) {
            throw new ForbiddenException('Only merchant owners can update members');
          }
        }

        await elevateToAdmin();

        const member = await tx.merchantMember.findFirst({
          where: { id: memberId, merchantId },
        });
        if (!member) {
          throw new NotFoundException('Merchant member not found');
        }

        if (
          platformRole !== 'ADMIN' &&
          member.role === 'OWNER' &&
          input.role !== 'OWNER'
        ) {
          // Never demote the last OWNER to STAFF.
          const ownerCount = await tx.merchantMember.count({
            where: { merchantId, role: 'OWNER' },
          });
          if (ownerCount <= 1) {
            throw new BadRequestException(
              'Cannot demote the last owner of a merchant',
            );
          }
        }

        return tx.merchantMember.update({
          where: { id: memberId },
          data: { role: input.role },
        });
      },
    );
  }

  async removeMerchantMember(
    merchantId: string,
    memberId: string,
    actorId: string,
    platformRole: string,
  ) {
    return this.withMemberManagementContext(
      actorId,
      platformRole,
      async (tx, elevateToAdmin) => {
        if (platformRole !== 'ADMIN') {
          const merchant = await tx.merchant.findUnique({
            where: { id: merchantId },
          });
          if (!merchant) {
            throw new NotFoundException('Merchant not found');
          }
          const actorMember = await tx.merchantMember.findFirst({
            where: { merchantId, userId: actorId, role: 'OWNER' },
          });
          if (!actorMember) {
            throw new ForbiddenException('Only merchant owners can remove members');
          }
        }

        await elevateToAdmin();

        const member = await tx.merchantMember.findFirst({
          where: { id: memberId, merchantId },
          include: { user: true },
        });
        if (!member) {
          throw new NotFoundException('Merchant member not found');
        }

        if (member.role === 'OWNER') {
          // An owner or admin removing the last owner would orphan the merchant.
          const ownerCount = await tx.merchantMember.count({
            where: { merchantId, role: 'OWNER' },
          });
          if (ownerCount <= 1) {
            throw new BadRequestException(
              'Cannot remove the last owner of a merchant',
            );
          }
        }

        return tx.merchantMember.delete({
          where: { id: memberId },
        });
      },
    );
  }

  async getMerchantMembers(merchantId: string, actorId: string, platformRole: string) {
    return this.withMemberManagementContext(
      actorId,
      platformRole,
      async (tx, elevateToAdmin) => {
        const merchant = await tx.merchant.findUnique({
          where: { id: merchantId },
        });
        if (!merchant) {
          throw new NotFoundException('Merchant not found');
        }

        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId, userId: actorId },
          });
          if (!member) {
            throw new ForbiddenException('Access denied');
          }
        }

        // Listing all members of a merchant requires reading other users'
        // rows; the actor was authorized above in this same transaction.
        await elevateToAdmin();

        return tx.merchantMember.findMany({
          where: { merchantId },
          include: { user: { select: { id: true, email: true, fullName: true } } },
        });
      },
    );
  }
}
