import {
  Controller,
  Get,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  Post,
  Body,
  Delete,
  Query,
} from '@nestjs/common';
import { CurrentUser, type AuthenticatedUser } from '../identity/current-user.decorator';
import { NotificationsService, ResWriter } from './notifications.service';
import type { IncomingMessage } from 'node:http';
import {
  notificationListQuerySchema,
  markNotificationsReadSchema,
  deleteNotificationsSchema,
} from '@markethub/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';

type SseResponse = {
  setHeader(name: string, value: string): void;
  write(chunk: string): void;
  end(): void;
};

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** GET /api/v1/notifications/stream - SSE stream of order notifications */
  @Get('stream')
  @HttpCode(HttpStatus.OK)
  stream(
    @Req() req: IncomingMessage & { socket: { setTimeout: (n: number) => void } },
    @Res() res: SseResponse,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    // Send an initial connected event so the client knows the stream is live.
    res.write(`data: ${JSON.stringify({ type: 'connected', userId: current.userId })}\n\n`);

    const writer: ResWriter = {
      write: (chunk: string) => res.write(chunk),
      close: () => {
        try {
          res.end();
        } catch {
          // ignore
        }
      },
    };

    const unsubscribe = this.notifications.subscribe(current.userId, writer);

    req.socket.setTimeout(0);
    req.on('close', () => {
      unsubscribe();
    });
    req.on('error', () => {
      unsubscribe();
    });
  }

  /** GET /api/v1/notifications - List notifications with cursor pagination */
  @Get()
  @HttpCode(HttpStatus.OK)
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query(new ZodValidationPipe(notificationListQuerySchema))
    query: { cursor?: string; limit: number; unreadOnly?: boolean },
  ) {
    return this.notifications.listNotifications(current.userId, query);
  }

  /** POST /api/v1/notifications/read - Mark notifications as read */
  @Post('read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(markNotificationsReadSchema))
    body: { ids: string[] },
  ) {
    const count = await this.notifications.markNotificationsRead(current.userId, body.ids);
    return { markedRead: count };
  }

  /** DELETE /api/v1/notifications - Delete notifications */
  @Delete()
  @HttpCode(HttpStatus.OK)
  async delete(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ZodValidationPipe(deleteNotificationsSchema))
    body: { ids: string[] },
  ) {
    const count = await this.notifications.deleteNotifications(current.userId, body.ids);
    return { deleted: count };
  }
}
