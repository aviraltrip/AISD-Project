import {
  BaseCheckpointSaver,
  Checkpoint,
  CheckpointMetadata,
  CheckpointTuple,
} from "@langchain/langgraph";
import { PrismaClient, Prisma } from "@prisma/client";
import type { RunnableConfig } from "@langchain/core/runnables";

export class PrismaCheckpointSaver extends BaseCheckpointSaver {
  constructor(private readonly prisma: PrismaClient) {
    super();
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return undefined;

    const checkpointId = config.configurable?.checkpoint_id as string | undefined;
    const row = checkpointId
      ? await this.prisma.agentCheckpoint.findUnique({
          where: { threadId_checkpointId: { threadId, checkpointId } },
        })
      : await this.prisma.agentCheckpoint.findFirst({
          where: { threadId },
          orderBy: { createdAt: "desc" },
        });

    if (!row) return undefined;

    return {
      config: {
        configurable: {
          thread_id: row.threadId,
          checkpoint_id: row.checkpointId,
        },
      },
      checkpoint: row.checkpointJson as unknown as Checkpoint,
      metadata: row.metadataJson as unknown as CheckpointMetadata,
      parentConfig: row.parentId
        ? {
            configurable: {
              thread_id: row.threadId,
              checkpoint_id: row.parentId,
            },
          }
        : undefined,
    };
  }

  async *list(config: RunnableConfig): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return;

    const rows = await this.prisma.agentCheckpoint.findMany({
      where: { threadId },
      orderBy: { createdAt: "desc" },
    });

    for (const row of rows) {
      yield {
        config: {
          configurable: {
            thread_id: row.threadId,
            checkpoint_id: row.checkpointId,
          },
        },
        checkpoint: row.checkpointJson as unknown as Checkpoint,
        metadata: row.metadataJson as unknown as CheckpointMetadata,
      };
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata
  ): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string;
    const parentId = config.configurable?.checkpoint_id as string | undefined;

    await this.prisma.agentCheckpoint.upsert({
      where: {
        threadId_checkpointId: {
          threadId,
          checkpointId: checkpoint.id,
        },
      },
      update: {
        checkpointJson: checkpoint as unknown as Prisma.InputJsonValue,
        metadataJson: metadata as unknown as Prisma.InputJsonValue,
      },
      create: {
        threadId,
        checkpointId: checkpoint.id,
        parentId: parentId ?? null,
        checkpointJson: checkpoint as unknown as Prisma.InputJsonValue,
        metadataJson: metadata as unknown as Prisma.InputJsonValue,
      },
    });

    return {
      configurable: {
        thread_id: threadId,
        checkpoint_id: checkpoint.id,
      },
    };
  }

  async putWrites(): Promise<void> {
    return;
  }
}
