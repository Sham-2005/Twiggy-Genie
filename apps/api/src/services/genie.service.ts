import type { Prisma, PrismaClient } from '@twiggy/database';
import {
  GenieAgent,
  type AiProvider,
  type ContextualRecommendationResolver,
  type GenieAgentResponse,
  type GenieAnalyticsResolver,
  type GenieConversationContext,
  type GenieLanguagePreference,
  type GenieStreamEvent,
  type GenieToolExecutor,
} from '@twiggy/ai-engine';
import { anonymizeUserRef } from '@twiggy/mcp-server';
import { HTTP_STATUS } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';

export interface ConversationSummaryDto {
  id: string;
  title: string | null;
  isActive: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetailDto {
  id: string;
  title: string | null;
  isActive: boolean;
  messages: {
    id: string;
    role: 'USER' | 'ASSISTANT' | 'SYSTEM' | 'TOOL';
    content: string;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export class GenieService {
  private readonly agent: GenieAgent;

  constructor(
    private readonly prisma: PrismaClient,
    tools: GenieToolExecutor,
    provider: AiProvider,
    contextualRecommender?: ContextualRecommendationResolver,
    analyticsResolver?: GenieAnalyticsResolver,
  ) {
    this.agent = new GenieAgent(tools, provider, contextualRecommender, analyticsResolver);
  }

  private extractContext(metadata: unknown): GenieConversationContext {
    if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
      const record = metadata as Record<string, unknown>;
      if (record.context && typeof record.context === 'object' && !Array.isArray(record.context)) {
        return record.context;
      }
    }
    return {};
  }

  private async ensureConversation(
    userId: string,
    conversationId: string | undefined,
    firstMessage: string,
  ): Promise<{ id: string; context: GenieConversationContext }> {
    if (conversationId) {
      const existing = await this.prisma.conversation.findFirst({
        where: { id: conversationId, userId },
        select: {
          id: true,
          messages: {
            where: { role: 'ASSISTANT' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { metadata: true },
          },
        },
      });
      if (!existing) {
        throw new HttpError(
          HTTP_STATUS.NOT_FOUND,
          'CONVERSATION_NOT_FOUND',
          'Conversation not found.',
        );
      }
      return {
        id: existing.id,
        context: this.extractContext(existing.messages[0]?.metadata),
      };
    }

    const title = firstMessage.trim().slice(0, 80) || 'New conversation';
    const created = await this.prisma.conversation.create({
      data: { userId, title, isActive: true },
      select: { id: true },
    });
    return { id: created.id, context: {} };
  }

  async chat(
    userId: string,
    input: {
      conversationId?: string;
      message: string;
      preferredLanguage?: GenieLanguagePreference;
    },
    onEvent?: (event: GenieStreamEvent) => void,
  ): Promise<GenieAgentResponse> {
    const conv = await this.ensureConversation(userId, input.conversationId, input.message);

    // Store user message (without secrets/tokens)
    await this.prisma.message.create({
      data: {
        conversationId: conv.id,
        role: 'USER',
        content: input.message,
      },
    });

    const response = await this.agent.handleTurn({
      conversationId: conv.id,
      userId,
      message: input.message,
      context: conv.context,
      ...(input.preferredLanguage ? { preferredLanguage: input.preferredLanguage } : {}),
      ...(onEvent ? { onEvent } : {}),
    });

    // Persist assistant response + sanitized metadata & context
    await this.prisma.$transaction([
      this.prisma.message.create({
        data: {
          conversationId: conv.id,
          role: 'ASSISTANT',
          content: response.reply,
          metadata: {
            requestId: response.requestId,
            intent: response.intent,
            language: response.language,
            languageSource: response.languageSource,
            toolCalls: response.observability.toolCalls,
            context: response.context,
            ...(response.structuredData ? { structuredData: response.structuredData } : {}),
          } as unknown as Prisma.InputJsonValue,
        },
      }),
      this.prisma.conversation.update({
        where: { id: conv.id },
        data: { updatedAt: new Date() },
      }),
    ]);

    // Structured observability log (no API keys, JWTs, passwords, or PII)
    console.info(
      JSON.stringify({
        service: 'twiggy-genie-x-ai',
        event: 'genie_turn_completed',
        userRef: anonymizeUserRef(userId),
        ...response.observability,
      }),
    );

    return response;
  }

  async listConversations(userId: string, limit = 20): Promise<ConversationSummaryDto[]> {
    const rows = await this.prisma.conversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: Math.min(50, Math.max(1, limit)),
      select: {
        id: true,
        title: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      isActive: row.isActive,
      messageCount: row._count.messages,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async getConversation(userId: string, conversationId: string): Promise<ConversationDetailDto> {
    const row = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!row) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'CONVERSATION_NOT_FOUND',
        'Conversation not found.',
      );
    }
    return {
      id: row.id,
      title: row.title,
      isActive: row.isActive,
      messages: row.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        metadata:
          m.metadata && typeof m.metadata === 'object' && !Array.isArray(m.metadata)
            ? (m.metadata as Record<string, unknown>)
            : null,
        createdAt: m.createdAt.toISOString(),
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async deleteConversation(userId: string, conversationId: string): Promise<void> {
    const deleted = await this.prisma.conversation.deleteMany({
      where: { id: conversationId, userId },
    });
    if (deleted.count === 0) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'CONVERSATION_NOT_FOUND',
        'Conversation not found.',
      );
    }
  }
}
