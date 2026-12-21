import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  ForbiddenException,
} from '@nestjs/common';
import { Public } from '../common/http/public.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  createCategorySchema,
  updateCategorySchema,
  createProductSchema,
  updateProductSchema,
  createProductVariantSchema,
  updateProductVariantSchema,
  createProductImageSchema,
  updateProductImageSchema,
  productListQuerySchema,
  type CreateCategoryInput,
  type UpdateCategoryInput,
  type CreateProductInput,
  type UpdateProductInput,
  type CreateProductVariantInput,
  type UpdateProductVariantInput,
  type CreateProductImageInput,
  type UpdateProductImageInput,
  type ProductListQuery,
} from '@markethub/contracts';
import { CurrentUser, type AuthenticatedUser } from '../identity/current-user.decorator';
import { CatalogService } from './catalog.service';
import {
  presentCategory,
  presentProduct,
  presentProductDetail,
  presentProductVariant,
  presentProductImage,
} from './catalog-presenter';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  /* ---------- Category (Admin-managed, public read) ---------- */

  @Public()
  @Get('categories')
  async listCategories(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    const parsedLimit = limit ? Number(limit) : 20;
    const result = await this.catalog.listCategories({
      cursor,
      limit: Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 20,
    });
    return {
      items: result.items.map(presentCategory),
      nextCursor: result.nextCursor,
      // Back-compat alias for existing clients.
      categories: result.items.map(presentCategory),
    };
  }

  @Public()
  @Get('categories/:id')
  async getCategory(@Param('id') id: string) {
    const category = await this.catalog.getCategory(id);
    return { category: presentCategory(category) };
  }

  @Post('categories')
  @HttpCode(HttpStatus.CREATED)
  async createCategory(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCategorySchema)) input: CreateCategoryInput,
  ) {
    if (current.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Only admins can create categories');
    }
    const category = await this.catalog.createCategory(
      input,
      current.userId,
      true,
    );
    return { category: presentCategory(category) };
  }

  @Patch('categories/:id')
  async updateCategory(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateCategorySchema)) input: UpdateCategoryInput,
  ) {
    if (current.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Only admins can update categories');
    }
    const category = await this.catalog.updateCategory(
      id,
      input,
      current.userId,
      true,
    );
    return { category: presentCategory(category) };
  }

  @Patch('categories/:id/archive')
  async archiveCategory(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body() body: { archived: boolean },
  ) {
    if (current.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Only admins can archive categories');
    }
    const category = await this.catalog.archiveCategory(
      id,
      current.userId,
      true,
      !!body.archived,
    );
    return { category: presentCategory(category) };
  }

  @Delete('categories/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteCategory(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (current.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Only admins can delete categories');
    }
    await this.catalog.deleteCategory(id, current.userId, true);
  }

  /* ---------- Product (merchant-owned, public read) ---------- */

  @Public()
  @Get('products')
  async listProducts(
    @Query(new ZodValidationPipe(productListQuerySchema)) query: ProductListQuery,
  ) {
    const result = await this.catalog.listProducts(query);
    return {
      items: result.items.map(presentProductDetail),
      nextCursor: result.nextCursor,
    };
  }

  @Get('products/mine')
  async listMyProducts(
    @CurrentUser() current: AuthenticatedUser,
    @Query('merchant') merchantId: string,
  ) {
    const result = await this.catalog.listMyProducts(
      current.userId,
      current.platformRole,
      merchantId,
    );
    return {
      items: result.items.map(presentProductDetail),
      nextCursor: result.nextCursor,
    };
  }

  @Public()
  @Get('products/:id')
  async getProduct(@Param('id') id: string) {
    const product = await this.catalog.getProductDetail(id);
    return { product: presentProductDetail(product) };
  }

  @Post('products')
  @HttpCode(HttpStatus.CREATED)
  async createProduct(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductSchema)) input: CreateProductInput,
  ) {
    const product = await this.catalog.createProduct(
      current.userId,
      current.platformRole,
      input,
    );
    return { product: presentProduct(product) };
  }

  @Patch('products/:id')
  async updateProduct(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProductSchema)) input: UpdateProductInput,
  ) {
    const product = await this.catalog.updateProduct(
      id,
      current.userId,
      current.platformRole,
      input,
    );
    return { product: presentProduct(product) };
  }

  @Post('products/:id/variants')
  @HttpCode(HttpStatus.CREATED)
  async createProductVariant(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductVariantSchema)) input: CreateProductVariantInput,
  ) {
    const variant = await this.catalog.createProductVariant(
      current.userId,
      current.platformRole,
      { ...input, productId: id },
    );
    return { variant: presentProductVariant(variant) };
  }

  @Patch('products/:id/variants/:variantId')
  async updateProductVariant(
    @Param('id') id: string,
    @Param('variantId') variantId: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProductVariantSchema)) input: UpdateProductVariantInput,
  ) {
    const variant = await this.catalog.updateProductVariant(
      variantId,
      current.userId,
      current.platformRole,
      input,
    );
    return { variant: presentProductVariant(variant) };
  }

  @Post('products/:id/images')
  @HttpCode(HttpStatus.CREATED)
  async createProductImage(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductImageSchema)) input: CreateProductImageInput,
  ) {
    const image = await this.catalog.createProductImage(
      current.userId,
      current.platformRole,
      { ...input, productId: id },
    );
    return { image: presentProductImage(image) };
  }

  @Patch('products/:id/images/:imageId')
  async updateProductImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProductImageSchema)) input: UpdateProductImageInput,
  ) {
    const image = await this.catalog.updateProductImage(
      imageId,
      current.userId,
      current.platformRole,
      input,
    );
    return { image: presentProductImage(image) };
  }
}
