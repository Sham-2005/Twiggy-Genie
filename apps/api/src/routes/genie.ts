import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { GenieAgentResponse } from '@twiggy/ai-engine';
import { HTTP_STATUS, type ApiResponse } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  ConversationDetailDto,
  ConversationSummaryDto,
  GenieService,
} from '../services/genie.service.js';

const chatSchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
    conversationId: z.string().uuid().optional(),
    preferredLanguage: z.enum(['auto', 'en', 'hi', 'hinglish']).optional(),
  })
  .strict();

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

function requireUserId(userId: string | undefined): string {
  if (!userId) {
    throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Authentication is required.');
  }
  return userId;
}

export function createGenieRouter(genieService: GenieService, requireAuth: RequestHandler): Router {
  const router = Router();
  router.use(requireAuth);

  router.post('/chat', async (req, res, next) => {
    try {
      const body = chatSchema.parse(req.body);
      const input: {
        conversationId?: string;
        message: string;
        preferredLanguage?: 'auto' | 'en' | 'hi' | 'hinglish';
      } = { message: body.message };
      if (body.conversationId) input.conversationId = body.conversationId;
      if (body.preferredLanguage) input.preferredLanguage = body.preferredLanguage;

      const response = await genieService.chat(requireUserId(req.auth?.userId), input);
      const payload: ApiResponse<GenieAgentResponse> = {
        success: true,
        data: response,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/chat/stream', async (req, res, next) => {
    try {
      const body = chatSchema.parse(req.body);
      const userId = requireUserId(req.auth?.userId);
      const input: {
        conversationId?: string;
        message: string;
        preferredLanguage?: 'auto' | 'en' | 'hi' | 'hinglish';
      } = { message: body.message };
      if (body.conversationId) input.conversationId = body.conversationId;
      if (body.preferredLanguage) input.preferredLanguage = body.preferredLanguage;

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      await genieService.chat(userId, input, (event) => {
        res.write(`event: ${event.type}\n`);
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      });

      res.end();
    } catch (error) {
      if (res.headersSent) {
        const message =
          error instanceof HttpError ? error.message : 'Streaming failed unexpectedly.';
        const code = error instanceof HttpError ? error.code : 'STREAM_ERROR';
        res.write(`event: error\n`);
        res.write(`data: ${JSON.stringify({ type: 'error', code, message })}\n\n`);
        res.end();
        return;
      }
      next(error);
    }
  });

  router.get('/conversations', async (req, res, next) => {
    try {
      const { limit } = listQuerySchema.parse(req.query);
      const items = await genieService.listConversations(requireUserId(req.auth?.userId), limit);
      const payload: ApiResponse<ConversationSummaryDto[]> = {
        success: true,
        data: items,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/conversations/:conversationId', async (req, res, next) => {
    try {
      const conversationId = z.string().uuid().parse(req.params.conversationId);
      const detail = await genieService.getConversation(
        requireUserId(req.auth?.userId),
        conversationId,
      );
      const payload: ApiResponse<ConversationDetailDto> = {
        success: true,
        data: detail,
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/conversations/:conversationId', async (req, res, next) => {
    try {
      const conversationId = z.string().uuid().parse(req.params.conversationId);
      await genieService.deleteConversation(requireUserId(req.auth?.userId), conversationId);
      const payload: ApiResponse<{ deleted: true }> = {
        success: true,
        data: { deleted: true },
        timestamp: new Date().toISOString(),
      };
      res.status(HTTP_STATUS.OK).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
