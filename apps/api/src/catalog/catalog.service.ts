import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { TenantContextService } from '../merchants/tenant-context.service';
import { ClsService } from 'nestjs-cls';
import {
  CreateCategoryInput,
  UpdateCategoryInput,
  CreateProductInput,
  UpdateProductInput,
  CreateProductVariantInput,
  UpdateProductVariantInput,
  CreateProductImageInput,
  UpdateProductImageInput,
  ProductListQuery,
} from '@markethub/contracts';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

const PRODUCT_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['ACTIVE'],
  ACTIVE: ['ARCHIVED'],
  ARCHIVED: ['ACTIVE'],
};

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly cls: ClsService,
  ) {}

  /* ---------- Category (platform-wide, Admin-managed; public reads active only) ---------- */

  async listCategories({ cursor, limit }: { cursor?: string; limit?: number }) {
    return this.tenantContext.withNoTenantContext(async (tx) => {
      const where: Prisma.CategoryWhereInput = { archivedAt: null };
      if (cursor) {
        where.id = { gt: cursor };
      }
      const take = (limit ?? 50) + 1;
      const rows = await tx.category.findMany({
        where,
        take,
        orderBy: { id: 'asc' },
      });
      const items = rows.slice(0, limit ?? 50);
      return {
        items,
        nextCursor: rows.length > take - 1 ? items[items.length - 1]!.id : null,
      };
    });
  }

  async getCategory(id: string) {
    return this.tenantContext.withNoTenantContext(async (tx) => {
      const category = await tx.category.findFirst({
        where: { id, archivedAt: null },
      });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      return category;
    });
  }

  async createCategory(input: CreateCategoryInput, currentUserId: string, isAdmin: boolean) {
    return this.tenantContext.withUserContext(currentUserId, isAdmin, async (tx) => {
      if (!isAdmin) {
        throw new ForbiddenException('Only admins can create categories');
      }
      let created;
      try {
        created = await tx.category.create({
          data: {
            name: input.name,
            slug: input.slug,
            position: input.position ?? 0,
            parentId: input.parentId ?? null,
          },
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ConflictException('A category with this slug already exists');
        }
        throw error;
      }
      await tx.auditLog.create({
        data: {
          actorId: currentUserId,
          action: 'CATEGORY_CREATED',
          entityType: 'Category',
          entityId: created.id,
          ip: (this.cls.get('ip') as string | null) ?? null,
          requestId: this.cls.getId() ?? null,
        },
      });
      return created;
    });
  }

  async updateCategory(
    id: string,
    input: UpdateCategoryInput,
    currentUserId: string,
    isAdmin: boolean,
  ) {
    return this.tenantContext.withUserContext(currentUserId, isAdmin, async (tx) => {
      if (!isAdmin) {
        throw new ForbiddenException('Only admins can update categories');
      }
      const category = await tx.category.findUnique({ where: { id } });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      const data: Record<string, unknown> = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.slug !== undefined) data.slug = input.slug;
      if (input.position !== undefined) data.position = input.position;
      if (input.parentId !== undefined) data.parentId = input.parentId;
      if (input.archivedAt !== undefined) data.archivedAt = input.archivedAt ?? null;
      try {
        return await tx.category.update({ where: { id }, data: data as Prisma.CategoryUpdateInput });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ConflictException('A category with this slug already exists');
        }
        throw error;
      }
    });
  }

  async archiveCategory(
    id: string,
    currentUserId: string,
    isAdmin: boolean,
    archived: boolean,
  ) {
    return this.tenantContext.withUserContext(currentUserId, isAdmin, async (tx) => {
      if (!isAdmin) {
        throw new ForbiddenException('Only admins can archive categories');
      }
      const category = await tx.category.findUnique({ where: { id } });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      return tx.category.update({
        where: { id },
        data: { archivedAt: archived ? new Date() : null },
      });
    });
  }

  async deleteCategory(id: string, currentUserId: string, isAdmin: boolean) {
    return this.tenantContext.withUserContext(currentUserId, isAdmin, async (tx) => {
      if (!isAdmin) {
        throw new ForbiddenException('Only admins can delete categories');
      }
      const category = await tx.category.findUnique({ where: { id } });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
      const [productCount, childCount] = await Promise.all([
        tx.product.count({ where: { categoryId: id } }),
        tx.category.count({ where: { parentId: id } }),
      ]);
      if (productCount > 0 || childCount > 0) {
        throw new BadRequestException(
          'Cannot delete a category referenced by products or child categories',
        );
      }
      await tx.category.delete({ where: { id } });
    });
  }

  /* ---------- Product (merchant-owned, public read) ---------- */

  async listProducts(query: ProductListQuery) {
    return this.tenantContext.withNoTenantContext(async (tx) => {
      const where: Prisma.ProductWhereInput = {
        status: 'ACTIVE',
        merchant: { status: 'APPROVED' },
      };
      if (query.cursor) {
        where.id = { gt: query.cursor };
      }
      if (query.category) {
        where.categoryId = query.category;
      }
      if (query.merchant) {
        where.merchantId = query.merchant;
      }
      // Public listing is always restricted to ACTIVE products; never let a
      // client-supplied `status` override the public visibility rule.
      if (query.q) {
        where.OR = [
          { title: { contains: query.q, mode: 'insensitive' } },
          { slug: { contains: query.q, mode: 'insensitive' } },
          { description: { contains: query.q, mode: 'insensitive' } },
        ];
      }
      const rows = await tx.product.findMany({
        where,
        take: query.limit + 1,
        orderBy: { id: 'asc' },
        // Public responses must not expose sensitive merchant columns.
        include: {
          merchant: { select: { id: true, name: true, slug: true, status: true } },
          variants: { include: { stock: true } },
          images: true,
        },
      });
      const items = rows.slice(0, query.limit);
      return {
        items,
        nextCursor: rows.length > query.limit ? items[items.length - 1]!.id : null,
      };
    });
  }

  async listMyProducts(userId: string, platformRole: string, merchantId: string) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId, userId },
          });
          if (!member) {
            throw new ForbiddenException('Access denied');
          }
        }
        // The caller is authorized for this merchant; pin merchant-scoped RLS
        // for the product/variant/image reads in the same transaction.
        await this.tenantContext.setMerchantContextInTx(tx, merchantId);
        const where: Prisma.ProductWhereInput = { merchantId };
        const rows = await tx.product.findMany({
          where,
          orderBy: { updatedAt: 'desc' },
          include: { variants: true, images: true },
        });
        return { items: rows, nextCursor: null };
      },
    );
  }

  async getProductDetail(id: string) {
    return this.tenantContext.withNoTenantContext(async (tx) => {
      const product = await tx.product.findFirst({
        where: {
          id,
          status: 'ACTIVE',
          merchant: { status: 'APPROVED' },
        },
        include: {
          merchant: { select: { id: true, name: true, slug: true, status: true } },
          variants: { include: { stock: true } },
          images: true,
        },
      });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
      return product;
    });
  }

  async createProduct(
    userId: string,
    platformRole: string,
    input: CreateProductInput,
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: input.merchantId, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Only merchant owners can create products');
          }
        }
        if (input.categoryId) {
          const category = await tx.category.findUnique({
            where: { id: input.categoryId },
          });
          if (!category || category.archivedAt !== null) {
            throw new BadRequestException('Only active categories can be assigned');
          }
        }
        await this.tenantContext.setMerchantContextInTx(tx, input.merchantId);
        let created;
        try {
          created = await tx.product.create({
            data: {
              merchantId: input.merchantId,
              categoryId: input.categoryId ?? null,
              title: input.title,
              slug: input.slug,
              description: input.description ?? null,
              status: 'DRAFT',
              attributes: (input.attributes ?? {}) as Prisma.InputJsonValue,
            },
            include: { merchant: true },
          });
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new ConflictException('A product with this slug already exists for this merchant');
          }
          throw error;
        }
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'PRODUCT_CREATED',
            entityType: 'Product',
            entityId: created.id,
            ip: (this.cls.get('ip') as string | null) ?? null,
            requestId: this.cls.getId() ?? null,
          },
        });
        return created;
      },
    );
  }

  async updateProduct(
    id: string,
    userId: string,
    platformRole: string,
    input: UpdateProductInput,
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const product = await tx.product.findUnique({ where: { id } });
        if (!product) {
          throw new NotFoundException('Product not found');
        }
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: product.merchantId, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Access denied');
          }
        }
        // Pin the verified product's merchant scope for the update and audit
        // row in the same transaction (no nested transaction).
        await this.tenantContext.setMerchantContextInTx(tx, product.merchantId);
        if (input.status && input.status !== product.status) {
          const allowed = PRODUCT_TRANSITIONS[product.status] ?? [];
          if (!allowed.includes(input.status)) {
            throw new BadRequestException(
              `Illegal product transition from ${product.status} to ${input.status}`,
            );
          }
        }
        if (input.categoryId !== undefined && input.categoryId !== null) {
          const category = await tx.category.findUnique({
            where: { id: input.categoryId },
          });
          if (!category || category.archivedAt !== null) {
            throw new BadRequestException('Only active categories can be assigned');
          }
        }
        const data: Record<string, unknown> = {};
        if (input.title !== undefined) data.title = input.title;
        if (input.slug !== undefined) data.slug = input.slug;
        if (input.description !== undefined) data.description = input.description;
        if (input.status !== undefined) data.status = input.status;
        if (input.attributes !== undefined) data.attributes = input.attributes;
        if (input.categoryId !== undefined) data.categoryId = input.categoryId ?? null;
        try {
          const updated = await tx.product.update({
            where: { id },
            data: data as Prisma.ProductUpdateInput,
          });
          await tx.auditLog.create({
            data: {
              actorId: userId,
              action: 'PRODUCT_UPDATED',
              entityType: 'Product',
              entityId: id,
              ip: (this.cls.get('ip') as string | null) ?? null,
              requestId: this.cls.getId() ?? null,
            },
          });
          return updated;
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new ConflictException('A product with this slug already exists for this merchant');
          }
          throw error;
        }
      },
    );
  }

  async createProductVariant(
    userId: string,
    platformRole: string,
    input: CreateProductVariantInput & { productId: string },
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const product = await tx.product.findUnique({
          where: { id: input.productId },
          include: { merchant: true },
        });
        if (!product) {
          throw new NotFoundException('Product not found');
        }
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: product.merchantId, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Only merchant owners can create variants');
          }
        }
        if (product.status !== 'ACTIVE') {
          throw new BadRequestException('Variants can only be created for active products');
        }
        if (product.merchant.status !== 'APPROVED') {
          throw new BadRequestException('Variants can only be created for approved merchants');
        }
        await this.tenantContext.setMerchantContextInTx(tx, product.merchantId);
        let created;
        try {
          created = await tx.productVariant.create({
            data: {
              productId: input.productId,
              merchantId: product.merchantId,
              sku: input.sku,
              options: (input.options ?? {}) as Prisma.InputJsonValue,
              priceMinor: input.priceMinor,
              compareAtMinor: input.compareAtMinor ?? null,
              currency: input.currency ?? 'PKR',
              weightGrams: input.weightGrams ?? null,
              isActive: input.isActive ?? true,
            },
          });
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new ConflictException('A variant with this SKU already exists for this merchant');
          }
          throw error;
        }
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'PRODUCT_VARIANT_CREATED',
            entityType: 'ProductVariant',
            entityId: created.id,
            ip: (this.cls.get('ip') as string | null) ?? null,
            requestId: this.cls.getId() ?? null,
          },
        });
        return created;
      },
    );
  }

  async updateProductVariant(
    variantId: string,
    userId: string,
    platformRole: string,
    input: UpdateProductVariantInput,
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const variant = await tx.productVariant.findUnique({
          where: { id: variantId },
          include: { product: { include: { merchant: true } } },
        });
        if (!variant) {
          throw new NotFoundException('Variant not found');
        }
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: variant.product.merchantId, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Only merchant owners can update variants');
          }
        }
        if (input.priceMinor !== undefined && variant.product.status !== 'ACTIVE') {
          throw new BadRequestException('Product must be active to change variant price');
        }
        await this.tenantContext.setMerchantContextInTx(tx, variant.product.merchantId);
        const data: Record<string, unknown> = {};
        if (input.sku !== undefined) data.sku = input.sku;
        if (input.options !== undefined) data.options = input.options as Prisma.InputJsonValue;
        if (input.priceMinor !== undefined) data.priceMinor = input.priceMinor;
        if (input.compareAtMinor !== undefined) data.compareAtMinor = input.compareAtMinor ?? null;
        if (input.currency !== undefined) data.currency = input.currency;
        if (input.weightGrams !== undefined) data.weightGrams = input.weightGrams ?? null;
        if (input.isActive !== undefined) data.isActive = input.isActive;
        try {
          const updated = await tx.productVariant.update({
            where: { id: variantId },
            data: data as Prisma.ProductVariantUpdateInput,
          });
          await tx.auditLog.create({
            data: {
              actorId: userId,
              action: 'PRODUCT_VARIANT_UPDATED',
              entityType: 'ProductVariant',
              entityId: variantId,
              ip: (this.cls.get('ip') as string | null) ?? null,
              requestId: this.cls.getId() ?? null,
            },
          });
          return updated;
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new ConflictException('A variant with this SKU already exists for this merchant');
          }
          throw error;
        }
      },
    );
  }

  async createProductImage(
    userId: string,
    platformRole: string,
    input: CreateProductImageInput & { productId: string },
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const product = await tx.product.findUnique({
          where: { id: input.productId },
          include: { merchant: true },
        });
        if (!product) {
          throw new NotFoundException('Product not found');
        }
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: product.merchantId, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Only merchant owners can add product images');
          }
        }
        const file = await tx.fileAsset.findUnique({ where: { id: input.fileId } });
        if (!file) {
          throw new NotFoundException('File asset not found');
        }
        if (file.merchantId !== product.merchantId) {
          throw new ForbiddenException('File asset belongs to a different merchant');
        }
        if (file.status !== 'VALIDATED') {
          throw new BadRequestException('Only validated file assets can be attached as product images');
        }
        await this.tenantContext.setMerchantContextInTx(tx, product.merchantId);
        let created;
        try {
          created = await tx.productImage.create({
            data: {
              productId: input.productId,
              merchantId: product.merchantId,
              fileId: input.fileId,
              position: input.position ?? 0,
              altText: input.altText ?? null,
            },
          });
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw new ConflictException('A product image with this position already exists');
          }
          throw error;
        }
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'PRODUCT_IMAGE_CREATED',
            entityType: 'ProductImage',
            entityId: created.id,
            ip: (this.cls.get('ip') as string | null) ?? null,
            requestId: this.cls.getId() ?? null,
          },
        });
        return created;
      },
    );
  }

  async updateProductImage(
    imageId: string,
    userId: string,
    platformRole: string,
    input: UpdateProductImageInput,
  ) {
    return this.tenantContext.withUserContext(
      userId,
      platformRole === 'ADMIN',
      async (tx) => {
        const image = await tx.productImage.findUnique({
          where: { id: imageId },
          include: { product: true },
        });
        if (!image) {
          throw new NotFoundException('Product image not found');
        }
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: image.product.merchantId, userId, role: 'OWNER' },
          });
          if (!member) {
            throw new ForbiddenException('Only merchant owners can update product images');
          }
        }
        await this.tenantContext.setMerchantContextInTx(tx, image.product.merchantId);
        const data: Record<string, unknown> = {};
        if (input.position !== undefined) data.position = input.position;
        if (input.altText !== undefined) data.altText = input.altText ?? null;
        const updated = await tx.productImage.update({
          where: { id: imageId },
          data: data as Prisma.ProductImageUpdateInput,
        });
        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: 'PRODUCT_IMAGE_UPDATED',
            entityType: 'ProductImage',
            entityId: imageId,
            ip: (this.cls.get('ip') as string | null) ?? null,
            requestId: this.cls.getId() ?? null,
          },
        });
        return updated;
      },
    );
  }
}
