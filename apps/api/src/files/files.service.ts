import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Inject,
} from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { ClsService } from 'nestjs-cls';
import { TenantContextService } from '../merchants/tenant-context.service';
import { STORAGE_PORT, type StoragePort } from './storage.port';
import { APP_CONFIG } from '../config.module';
import type { AppConfig } from '@markethub/config';
import sharp from 'sharp';
import crypto from 'node:crypto';

const MAX_FILE_BYTES = 10_000_000; // 10 MB (matches packages/contracts)

// Executable magic bytes that must never be accepted (MZ/PE, ELF, Mach-O).
// Each entry: { hex: string, bytes: number } - bytes is how many bytes to compare
const EXECUTABLE_MAGIC = [
  { hex: '4d5a', bytes: 2 },        // MZ (PE)
  { hex: '7f454c46', bytes: 4 },    // ELF
  { hex: 'cafebabe', bytes: 4 },    // Mach-O / Java class
  { hex: 'feedface', bytes: 4 },    // Mach-O 64-bit
];

type ImageMagicEntry = {
  bytes: number[];
  mime: string;
  ext: string;
  checkWebP?: boolean;
};

const IMAGE_MAGIC: Record<string, ImageMagicEntry> = {
  png: { bytes: [0x89, 0x50, 0x4e, 0x47], mime: 'image/png', ext: 'png' },
  jpeg: { bytes: [0xff, 0xd8, 0xff], mime: 'image/jpeg', ext: 'jpg' },
  gif: { bytes: [0x47, 0x49, 0x46, 0x38], mime: 'image/gif', ext: 'gif' },
  // WebP: RIFF container with WEBP signature at offset 8
  webp: { bytes: [0x52, 0x49, 0x46, 0x46], mime: 'image/webp', ext: 'webp', checkWebP: true },
  // SVG: accept both "<svg..." and "<?xml..." prefixes; validate the root is svg.
  svg: { bytes: [0x3c, 0x73, 0x76, 0x67], mime: 'image/svg+xml', ext: 'svg' },
  svgXml: { bytes: [0x3c, 0x3f, 0x78, 0x6d], mime: 'image/svg+xml', ext: 'svg' },
};

const VARIANTS = [
  { name: 'thumbnail', width: 300, height: 300 },
  { name: 'preview', width: 800, height: 800 },
];

function readMagicBytes(buffer: Buffer, offset = 0, length = 4): number[] {
  const magic: number[] = [];
  for (let i = 0; i < length; i++) {
    const idx = offset + i;
    magic.push(idx < buffer.length ? buffer[idx] : 0);
  }
  return magic;
}

function bytesEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isExecutableMagic(magic: number[]): boolean {
  for (const sig of EXECUTABLE_MAGIC) {
    if (magic.length >= sig.bytes) {
      const hex = Buffer.from(magic.slice(0, sig.bytes)).toString('hex');
      if (hex === sig.hex) return true;
    }
  }
  return false;
}

function detectExtAndMime(buffer: Buffer): { ext: string | null; mime: string | null } {
  const magic = readMagicBytes(buffer, 0, 12); // Read up to 12 bytes for WebP check
  for (const info of Object.values(IMAGE_MAGIC)) {
    if (bytesEqual(magic.slice(0, info.bytes.length), info.bytes)) {
      // Special handling for WebP: verify WEBP signature at offset 8
      if (info.checkWebP) {
        const webpSig = readMagicBytes(buffer, 8, 4);
        if (!bytesEqual(webpSig, [0x57, 0x45, 0x42, 0x50])) { // "WEBP"
          continue;
        }
      }
      return { ext: info.ext, mime: info.mime };
    }
  }
  return { ext: null, mime: null };
}

function isSvgMarkup(buffer: Buffer): boolean {
  const head = buffer.toString('utf8', 0, Math.min(buffer.length, 64));
  return /^\s*<\s*svg\b/i.test(head);
}

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly cls: ClsService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async presignUpload(
    actorId: string,
    platformRole: string,
    merchantId: string,
    contentType: string,
    sizeBytes: number,
    fileName: string | undefined,
  ) {
    // Authorization and file creation in one merchant transaction
    return this.tenantContext.withMerchantContext(
      actorId,
      merchantId,
      platformRole === 'ADMIN',
      async (tx) => {
        // Verify membership
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId, userId: actorId },
          });
          if (!member) {
            throw new ForbiddenException('You are not a member of this merchant');
          }
        }

        if (sizeBytes <= 0 || sizeBytes > MAX_FILE_BYTES) {
          throw new BadRequestException(
            `File size must be between 1 and ${MAX_FILE_BYTES} bytes`,
          );
        }

        const objectKey = `uploads/${merchantId}/${crypto.randomUUID()}-${this.safeFileName(
          fileName ?? 'file',
        )}`;

        const created = await tx.fileAsset.create({
          data: {
            merchantId,
            bucket: this.config.S3_BUCKET,
            objectKey,
            contentType,
            sizeBytes,
            status: 'PENDING',
            variants: {},
            createdBy: actorId,
          },
        });

        const { uploadUrl, fields } = await this.storage.presignPost({
          objectKey,
          contentType,
          sizeBytes,
        });

        return {
          fileAssetId: created.id,
          objectKey: created.objectKey,
          fileAsset: {
            id: created.id,
            merchantId: created.merchantId,
            bucket: created.bucket,
            objectKey: created.objectKey,
            contentType: created.contentType,
            sizeBytes: created.sizeBytes,
            status: created.status,
            variants: created.variants,
            createdBy: created.createdBy,
            createdAt: created.createdAt.toISOString(),
            updatedAt: created.updatedAt.toISOString(),
          },
          uploadUrl,
          fields,
        };
      },
    );
  }

  async completeUpload(actorId: string, platformRole: string, fileAssetId: string) {
    // Resolve the file's merchant under user/member RLS, verify membership,
    // then pin the merchant scope for the write in the same transaction.
    return this.tenantContext.withUserContext(
      actorId,
      platformRole === 'ADMIN',
      async (tx) => {
        // Load file first to get merchantId (member/admin SELECT policy).
        const file = await tx.fileAsset.findUnique({
          where: { id: fileAssetId },
        });
        if (!file) {
          throw new NotFoundException('File asset not found');
        }

        // Verify membership for this file's merchant
        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: file.merchantId, userId: actorId },
          });
          if (!member) {
            throw new ForbiddenException('You are not a member of this merchant');
          }
        }

        await this.tenantContext.setMerchantContextInTx(tx, file.merchantId);

        if (file.status !== 'PENDING') {
          throw new BadRequestException(
            `File asset is already ${file.status.toLowerCase()}`,
          );
        }

        let buffer: Buffer;
        try {
          buffer = await this.storage.getObject(file.objectKey);
        } catch {
          // Transient storage-read failure: fail safely instead of marking a
          // possibly-valid file as terminally REJECTED.
          throw new BadRequestException('Uploaded object could not be read from storage');
        }

        // Enforce the actual uploaded size and the 10 MB limit server-side.
        if (buffer.length <= 0 || buffer.length > MAX_FILE_BYTES) {
          throw new BadRequestException(
            `Uploaded file size must be between 1 and ${MAX_FILE_BYTES} bytes`,
          );
        }

        const magic = readMagicBytes(buffer, 0, 4);
        if (isExecutableMagic(magic)) {
          await this.markRejectedAndCommit(file.id, file.merchantId, actorId, platformRole);
          throw new BadRequestException('File type is not allowed (executable)');
        }

        const { ext, mime } = detectExtAndMime(buffer);

        // SVG: accept either magic prefix or genuine svg markup.
        let isSvg = ext === 'svg';
        if (!isSvg && isSvgMarkup(buffer)) {
          isSvg = true;
        }
        if (!ext) {
          await this.markRejectedAndCommit(file.id, file.merchantId, actorId, platformRole);
          throw new BadRequestException('Unrecognized file type');
        }

        // Generate variants first (for non-SVG images), then mark as VALIDATED.
        // This ensures the file is never in VALIDATED state without variants.
        let variants: Record<string, unknown> = {};
        if (!isSvg) {
          try {
            variants = await this.generateVariants(file.id, file.merchantId, buffer, ext);
          } catch {
            await this.markRejectedAndCommit(file.id, file.merchantId, actorId, platformRole);
            throw new BadRequestException('Image variant generation failed');
          }
        }

        const updated = await tx.fileAsset.update({
          where: { id: file.id },
          data: {
            status: 'VALIDATED',
            contentType: mime ?? 'application/octet-stream',
            sizeBytes: buffer.length,
            variants: variants as Prisma.InputJsonValue,
          },
        });

        return {
          fileAsset: {
            id: updated.id,
            merchantId: updated.merchantId,
            bucket: updated.bucket,
            objectKey: updated.objectKey,
            contentType: updated.contentType,
            sizeBytes: updated.sizeBytes,
            status: updated.status,
            variants: updated.variants,
            createdBy: updated.createdBy,
            createdAt: updated.createdAt.toISOString(),
            updatedAt: updated.updatedAt.toISOString(),
          },
          variants,
        };
      },
    );
  }

  async listFiles(
    actorId: string,
    platformRole: string,
    merchantId: string | undefined,
    query: { cursor?: string; limit: number; status?: string },
  ) {
    if (platformRole === 'ADMIN') {
      return this.tenantContext.withUserContext(actorId, true, async (tx) =>
        this.listFilesInTx(tx, merchantId, query),
      );
    }

    if (!merchantId) {
      throw new BadRequestException('A merchant scope is required to list files');
    }

    return this.tenantContext.withMerchantContext(
      actorId,
      merchantId,
      false,
      async (tx) => {
        // Verify membership inside the transaction so RLS sees current_user_id.
        const member = await tx.merchantMember.findFirst({
          where: { userId: actorId, merchantId },
        });
        if (!member) {
          throw new ForbiddenException('You are not a member of this merchant');
        }
        return this.listFilesInTx(tx, merchantId, query);
      },
    );
  }

  private async listFilesInTx(
    tx: Prisma.TransactionClient,
    merchantId: string | undefined,
    query: { cursor?: string; limit: number; status?: string },
  ) {
    const where: Record<string, unknown> = {};
    if (merchantId) where.merchantId = merchantId;
    if (query.status) where.status = query.status;

    // Cursor pagination: order and cursor must use the same column (id).
    if (query.cursor) where.id = { lt: query.cursor };

    const take = query.limit + 1;
    const items = await tx.fileAsset.findMany({
      where,
      take,
      orderBy: { id: 'desc' },
    });

    let nextCursor: string | null = null;
    const result = items.slice(0, query.limit);
    if (items.length > query.limit) {
      nextCursor = result[result.length - 1]!.id;
    }
    return { items: result.map(this.presentFileAsset), nextCursor };
  }

  async getFile(actorId: string, platformRole: string, fileAssetId: string) {
    // Resolve the file under user/member RLS; non-members cannot see it.
    return this.tenantContext.withUserContext(
      actorId,
      platformRole === 'ADMIN',
      async (tx) => {
        const file = await tx.fileAsset.findUnique({
          where: { id: fileAssetId },
        });
        if (!file) {
          throw new NotFoundException('File asset not found');
        }

        if (platformRole !== 'ADMIN') {
          const member = await tx.merchantMember.findFirst({
            where: { merchantId: file.merchantId, userId: actorId },
          });
          if (!member) {
            throw new ForbiddenException('You are not a member of this merchant');
          }
        }

        return this.presentFileAsset(file);
      },
    );
  }

  async getFileUrl(actorId: string, platformRole: string, fileAssetId: string) {
    const file = await this.getFile(actorId, platformRole, fileAssetId);
    if (!file) {
      throw new NotFoundException('File asset not found');
    }
    const url = await this.storage.getObjectUrl(file.objectKey);
    return { url };
  }

  private async markRejectedTx(
    tx: Prisma.TransactionClient,
    fileAssetId: string,
    actorId: string,
  ) {
    await tx.fileAsset.update({
      where: { id: fileAssetId },
      data: { status: 'REJECTED' },
    });
    await tx.auditLog.create({
      data: {
        actorId,
        action: 'FILE_REJECTED',
        entityType: 'FileAsset',
        entityId: fileAssetId,
        ip: (this.cls.get('ip') as string | null) ?? null,
        requestId: this.cls.getId() ?? null,
      },
    });
  }

  /**
   * Mark file as REJECTED in a separate committed transaction (Issue 14).
   * Carries the merchant tenant context because the caller's transaction is
   * rolled back when completeUpload rejects the upload.
   */
  private async markRejectedAndCommit(
    fileAssetId: string,
    merchantId: string,
    actorId: string,
    platformRole: string,
  ): Promise<void> {
    await this.tenantContext.withMerchantContext(
      actorId,
      merchantId,
      platformRole === 'ADMIN',
      async (tx) => {
        await this.markRejectedTx(tx, fileAssetId, actorId);
      },
    );
  }

  private async generateVariants(
    fileAssetId: string,
    merchantId: string,
    buffer: Buffer,
    ext: string,
  ): Promise<Record<string, unknown>> {
    const sharpInstance = sharp(buffer);
    const variants: Record<string, unknown> = {};

    for (const variant of VARIANTS) {
      const variantBuffer = await sharpInstance
        .resize(variant.width, variant.height, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .toBuffer();

      // Store ACTUAL output dimensions, not requested dimensions.
      const metadata = await sharp(variantBuffer).metadata();
      const variantExt = ext === 'jpg' ? 'jpg' : ext;
      const objectKey = `variants/${merchantId}/${fileAssetId}/${variant.name}.${variantExt}`;
      await this.storage.uploadObject({
        objectKey,
        body: variantBuffer,
        contentType: `image/${variantExt === 'jpg' ? 'jpeg' : variantExt}`,
      });

      variants[variant.name] = {
        objectKey,
        contentType: `image/${variantExt === 'jpg' ? 'jpeg' : variantExt}`,
        sizeBytes: variantBuffer.length,
        width: metadata.width ?? variant.width,
        height: metadata.height ?? variant.height,
      };
    }

    return variants;
  }

  private safeFileName(fileName: string): string {
    return fileName
      .replace(/[^a-zA-Z0-9.\-_]/g, '_')
      .slice(0, 120);
  }

  private presentFileAsset(file: unknown) {
    return {
      id: (file as { id: string }).id,
      merchantId: (file as { merchantId: string }).merchantId,
      bucket: (file as { bucket: string }).bucket,
      objectKey: (file as { objectKey: string }).objectKey,
      contentType: (file as { contentType: string }).contentType,
      sizeBytes: (file as { sizeBytes: number }).sizeBytes,
      status: (file as { status: string }).status,
      variants: (file as { variants: Record<string, unknown> }).variants,
      createdBy: (file as { createdBy: string }).createdBy,
      createdAt: (file as { createdAt: Date }).createdAt.toISOString(),
      updatedAt: (file as { updatedAt: Date }).updatedAt.toISOString(),
    };
  }
}