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
} from '@nestjs/common';
import {
  createAddressSchema,
  updateAddressSchema,
  type CreateAddressInput,
  type UpdateAddressInput,
} from '@markethub/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../identity/current-user.decorator';
import { AddressService } from './address.service';

/** Authenticated customer's own shipping addresses (M7). */
@Controller('addresses')
export class AddressesController {
  constructor(private readonly addresses: AddressService) {}

  @Get()
  async list(@CurrentUser() current: AuthenticatedUser) {
    const items = await this.addresses.list(current.userId);
    return { items };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(createAddressSchema)) input: CreateAddressInput,
  ) {
    const address = await this.addresses.create(current.userId, input);
    return { address };
  }

  @Get(':id')
  async get(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const address = await this.addresses.get(current.userId, id);
    return { address };
  }

  @Patch(':id')
  async update(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateAddressSchema)) input: UpdateAddressInput,
  ) {
    const address = await this.addresses.update(current.userId, id, input);
    return { address };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async remove(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.addresses.remove(current.userId, id);
  }
}
