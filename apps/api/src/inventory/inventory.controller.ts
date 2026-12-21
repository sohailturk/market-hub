import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  inventoryAdjustSchema,
  type InventoryAdjustInput,
} from '@markethub/contracts';
import { CurrentUser, type AuthenticatedUser } from '../identity/current-user.decorator';
import { InventoryService } from './inventory.service';
import { presentInventoryItem, presentStockMovement } from './inventory-presenter';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Post('variants/:variantId/adjust')
  @HttpCode(HttpStatus.OK)
  async adjustStock(
    @CurrentUser() current: AuthenticatedUser,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(inventoryAdjustSchema)) input: InventoryAdjustInput,
  ) {
    const result = await this.inventory.adjustStock(
      current.userId,
      variantId,
      input,
    );
    return {
      inventory: presentInventoryItem(result.inventory),
      movement: presentStockMovement(result.movement),
    };
  }

  @Get('variants/:variantId')
  async getInventory(
    @CurrentUser() current: AuthenticatedUser,
    @Param('variantId') variantId: string,
  ) {
    const { inventory } = await this.inventory.getInventory(
      variantId,
      current.userId,
    );
    if (!inventory) {
      return { inventory: null, available: 0 };
    }
    return {
      inventory: presentInventoryItem(inventory),
      available: inventory.onHand - inventory.reserved,
    };
  }

  @Get('variants/:variantId/movements')
  @HttpCode(HttpStatus.OK)
  async listMovements(
    @CurrentUser() current: AuthenticatedUser,
    @Param('variantId') variantId: string,
  ) {
    const { movements } = await this.inventory.listMovements(
      variantId,
      current.userId,
    );
    return { movements: movements.map(presentStockMovement) };
  }
}
