import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  completeUploadSchema,
  fileListQuerySchema,
  presignUploadSchema,
  type CompleteUploadInput,
  type FileListQuery,
  type PresignUploadInput,
} from '@markethub/contracts';
import { CurrentUser, type AuthenticatedUser } from '../identity/current-user.decorator';
import { FilesService } from './files.service';

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('presign')
  @HttpCode(HttpStatus.OK)
  async presign(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(presignUploadSchema)) input: PresignUploadInput,
  ) {
    return this.files.presignUpload(
      current.userId,
      current.platformRole,
      input.merchantId,
      input.contentType,
      input.sizeBytes,
      input.fileName,
    );
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  async complete(
    @Param('id') fileAssetId: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(completeUploadSchema)) input: CompleteUploadInput,
  ) {
    if (input.fileAssetId !== fileAssetId) {
      throw new ForbiddenException('File asset id mismatch');
    }
    return this.files.completeUpload(current.userId, current.platformRole, fileAssetId);
  }

  @Get()
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query(new ZodValidationPipe(fileListQuerySchema)) query: FileListQuery,
  ) {
    return this.files.listFiles(
      current.userId,
      current.platformRole,
      query.merchant,
      { cursor: query.cursor, limit: query.limit, status: query.status },
    );
  }

  @Get(':id')
  async get(
    @Param('id') fileAssetId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.files.getFile(current.userId, current.platformRole, fileAssetId);
  }

  @Get(':id/url')
  async getUrl(
    @Param('id') fileAssetId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.files.getFileUrl(current.userId, current.platformRole, fileAssetId);
  }
}
