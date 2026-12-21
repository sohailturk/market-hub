import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Param,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import {
  createMerchantSchema,
  updateMerchantSchema,
  reviewMerchantSchema,
  addMerchantMemberSchema,
  updateMerchantMemberSchema,
  type CreateMerchantInput,
  type UpdateMerchantInput,
  type ReviewMerchantInput,
  type AddMerchantMemberInput,
  type UpdateMerchantMemberInput,
} from '@markethub/contracts';
import { CurrentUser, type AuthenticatedUser } from '../identity/current-user.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { MerchantService } from './merchant.service';
import { presentMerchant, presentMerchantMember } from './merchant-presenter';

@Controller('merchants')
export class MerchantController {
  constructor(private readonly merchantService: MerchantService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createMerchant(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(createMerchantSchema)) input: CreateMerchantInput,
  ) {
    const merchant = await this.merchantService.createMerchant(current.userId, input);
    return { merchant: presentMerchant(merchant) };
  }

  @Get()
  async listAllMerchants(
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (current.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Only admins can list all merchants');
    }
    const merchants = await this.merchantService.listAllMerchantsForAdmin(current.userId);
    return { merchants: merchants.map(presentMerchant) };
  }

  @Get('me')
  async listMyMerchants(
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const merchants = await this.merchantService.listMerchantsForUser(
      current.userId,
      current.platformRole,
    );
    return { merchants: merchants.map(presentMerchant) };
  }

  @Get(':id')
  async getMerchant(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const merchant = await this.merchantService.getMerchant(
      id,
      current.userId,
      current.platformRole,
    );
    return { merchant: presentMerchant(merchant) };
  }

  @Patch(':id')
  async updateMerchant(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateMerchantSchema)) input: UpdateMerchantInput,
  ) {
    const merchant = await this.merchantService.updateMerchant(
      id,
      current.userId,
      current.platformRole,
      input,
    );
    return { merchant: presentMerchant(merchant) };
  }

  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  async reviewMerchant(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(reviewMerchantSchema)) input: ReviewMerchantInput,
  ) {
    if (current.platformRole !== 'ADMIN') {
      throw new ForbiddenException('Only admins can review merchants');
    }

    const merchant = await this.merchantService.reviewMerchant(
      current.userId,
      id,
      input,
    );
    return { merchant: presentMerchant(merchant) };
  }

  @Get(':id/members')
  async getMerchantMembers(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const members = await this.merchantService.getMerchantMembers(
      id,
      current.userId,
      current.platformRole,
    );
    return { members: members.map(presentMerchantMember) };
  }

  @Post(':id/members')
  @HttpCode(HttpStatus.CREATED)
  async addMerchantMember(
    @Param('id') id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(addMerchantMemberSchema)) input: AddMerchantMemberInput,
  ) {
    const member = await this.merchantService.addMerchantMember(
      id,
      current.userId,
      current.platformRole,
      input,
    );
    return { member: presentMerchantMember(member) };
  }

  @Patch(':id/members/:memberId')
  async updateMerchantMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateMerchantMemberSchema)) input: UpdateMerchantMemberInput,
  ) {
    const member = await this.merchantService.updateMerchantMember(
      id,
      memberId,
      current.userId,
      current.platformRole,
      input,
    );
    return { member: presentMerchantMember(member) };
  }

  @Delete(':id/members/:memberId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMerchantMember(
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    await this.merchantService.removeMerchantMember(
      id,
      memberId,
      current.userId,
      current.platformRole,
    );
  }
}
