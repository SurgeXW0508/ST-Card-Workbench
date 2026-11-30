import type {
  RolePrompt,
  ThreadDocument,
  ThreadsIndexDocument,
  WorkbenchMessage,
} from '@/types';
import {
  ChatCompletionChannel,
  defaultChatCompletionChannel,
} from './chatCompletionChannel';
import {
  getThreadFileName,
  PersistenceQueue,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from './storage';

export interface BoundGenerationTarget {
  /** Originating thread document locked for the entire run */
  thread: ThreadDocument;
  /** Originating storage instance locked for the entire run */
  storage: WorkbenchStorageProvider;
  /** Originating persistence queue bound to `storage` */
  persistenceQueue: PersistenceQueue;
  /** Updates the originating storage's index summary for this thread without altering activeThreadId */
  buildBoundIndexSnapshot: (thread: ThreadDocument) => ThreadsIndexDocument;
}

export interface SendRunParams {
  target: BoundGenerationTarget;
  userMessage: WorkbenchMessage;
  assistantMessage: WorkbenchMessage;
  orderedPrompts: readonly RolePrompt[];
}

export interface RegenerateRunParams {
  target: BoundGenerationTarget;
  assistantMessage: WorkbenchMessage;
  orderedPrompts: readonly RolePrompt[];
}

export interface GenerationRunState {
  isRunning: boolean;
  boundThreadId: string | null;
}

interface ActiveRunRecord {
  controller: AbortController;
  boundThreadId: string;
  settlement: Promise<void>;
}

function cloneThreadForPersistence(thread: ThreadDocument): ThreadDocument {
  return {
    schemaVersion: 1,
    id: thread.id,
    title: thread.title,
    updatedAt: thread.updatedAt,
    messages: thread.messages.map((msg) => ({ ...msg })),
  };
}

/**
 * Single-active-generation runner enforcing:
 * - At most ONE in-flight generation per workbench instance.
 * - Synchronous AbortController creation before the first await.
 * - Strict binding to originating `{ thread, storage, persistenceQueue }`.
 * - Immediate persistence on send before model response; memory-only stream updates; directed settlement write.
 * - Lossless regenerate: restores original content & reasoning on `stopped` or `error`.
 * - Stop status determined strictly by local `controller.signal.aborted`.
 */
export class GenerationRunner {
  private readonly channel: ChatCompletionChannel;
  private activeRun: ActiveRunRecord | null = null;
  private readonly listeners = new Set<(state: GenerationRunState) => void>();

  constructor(channel: ChatCompletionChannel = defaultChatCompletionChannel) {
    this.channel = channel;
  }

  public isRunning(): boolean {
    return this.activeRun !== null;
  }

  public getState(): GenerationRunState {
    return {
      isRunning: this.activeRun !== null,
      boundThreadId: this.activeRun?.boundThreadId ?? null,
    };
  }

  public subscribe(listener: (state: GenerationRunState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private persistBoundThreadAndIndex(target: BoundGenerationTarget): Promise<void> {
    const threadSnap = cloneThreadForPersistence(target.thread);
    const indexSnap = target.buildBoundIndexSnapshot(threadSnap);
    const threadFile = getThreadFileName(threadSnap.id);

    return Promise.all([
      target.persistenceQueue.enqueue(threadFile, threadSnap, { immediate: true }),
      target.persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, indexSnap, { immediate: true }),
    ]).then(() => undefined);
  }

  /**
   * Starts a send generation bound to `params.target`.
   * Synchronously creates AbortController and pushes messages before the first await.
   */
  public startSend(params: SendRunParams): Promise<void> {
    if (this.activeRun) {
      return Promise.reject(new Error('已有生成任务正在进行中'));
    }

    const { target, userMessage, assistantMessage, orderedPrompts } = params;
    const controller = new AbortController();

    target.thread.messages.push(userMessage, assistantMessage);
    target.thread.updatedAt = Date.now();

    const settlement = (async () => {
      // Persist user message + assistant placeholder immediately on send.
      await this.persistBoundThreadAndIndex(target);

      try {
        const outcome = await this.channel.generate({
          orderedPrompts,
          signal: controller.signal,
          onProgress: ({ content, reasoning }) => {
            // Stream deltas update memory only; disk persistence occurs on settlement.
            if (content) {
              assistantMessage.content = content;
            }
            if (reasoning) {
              assistantMessage.reasoning = reasoning;
            }
          },
        });

        if (controller.signal.aborted || outcome.aborted) {
          assistantMessage.status = 'stopped';
          assistantMessage.errorMessage = undefined;
        } else {
          assistantMessage.content = outcome.content;
          assistantMessage.reasoning = outcome.reasoning;
          assistantMessage.status = 'done';
          assistantMessage.errorMessage = undefined;
        }
      } catch (err) {
        if (controller.signal.aborted) {
          assistantMessage.status = 'stopped';
          assistantMessage.errorMessage = undefined;
        } else {
          assistantMessage.status = 'error';
          assistantMessage.errorMessage = err instanceof Error ? err.message : String(err);
        }
      } finally {
        target.thread.updatedAt = Date.now();
        await this.persistBoundThreadAndIndex(target);
      }
    })();

    const record: ActiveRunRecord = {
      controller,
      boundThreadId: target.thread.id,
      settlement: settlement.finally(() => {
        if (this.activeRun === record) {
          this.activeRun = null;
          this.emitState();
        }
      }),
    };

    this.activeRun = record;
    this.emitState();

    return record.settlement;
  }

  /**
   * Starts a lossless regeneration bound to `params.target`.
   * Caches original content & reasoning; only replaces on non-empty `done`,
   * otherwise restores original reply with a non-destructive status notice.
   */
  public startRegenerate(params: RegenerateRunParams): Promise<void> {
    if (this.activeRun) {
      return Promise.reject(new Error('已有生成任务正在进行中'));
    }

    const { target, assistantMessage, orderedPrompts } = params;
    const controller = new AbortController();

    const previousContent = assistantMessage.content;
    const previousReasoning = assistantMessage.reasoning ?? '';
    const previousStatus =
      assistantMessage.status && assistantMessage.status !== 'streaming'
        ? assistantMessage.status
        : 'done';
    const previousCreatedAt = assistantMessage.createdAt;
    const previousUpdatedAt = target.thread.updatedAt;

    assistantMessage.content = '';
    assistantMessage.reasoning = '';
    assistantMessage.status = 'streaming';
    assistantMessage.errorMessage = undefined;

    const settlement = (async () => {
      let replaced = false;

      try {
        const outcome = await this.channel.generate({
          orderedPrompts,
          signal: controller.signal,
          onProgress: ({ content, reasoning }) => {
            if (content) {
              assistantMessage.content = content;
            }
            if (reasoning) {
              assistantMessage.reasoning = reasoning;
            }
          },
        });

        const hasNonEmptyOutput =
          outcome.content.trim().length > 0 || outcome.reasoning.trim().length > 0;

        if (!controller.signal.aborted && !outcome.aborted && hasNonEmptyOutput) {
          assistantMessage.content = outcome.content;
          assistantMessage.reasoning = outcome.reasoning;
          assistantMessage.status = 'done';
          assistantMessage.errorMessage = undefined;
          assistantMessage.createdAt = Date.now();
          target.thread.updatedAt = Date.now();
          replaced = true;
        } else {
          // Restore previous reply losslessly when stopped or empty.
          assistantMessage.content = previousContent;
          assistantMessage.reasoning = previousReasoning;
          assistantMessage.status = previousStatus;
          assistantMessage.createdAt = previousCreatedAt;
          target.thread.updatedAt = previousUpdatedAt;
          assistantMessage.errorMessage = controller.signal.aborted
            ? '重生成已停止，已保留原有回复。'
            : '重生成返回空响应，已保留原有回复。';
        }
      } catch (err) {
        assistantMessage.content = previousContent;
        assistantMessage.reasoning = previousReasoning;
        assistantMessage.status = previousStatus;
        assistantMessage.createdAt = previousCreatedAt;
        target.thread.updatedAt = previousUpdatedAt;
        const reason = err instanceof Error ? err.message : String(err);
        assistantMessage.errorMessage = controller.signal.aborted
          ? '重生成已停止，已保留原有回复。'
          : `重生成失败（${reason}），已保留原有回复。`;
      } finally {
        if (replaced) {
          await this.persistBoundThreadAndIndex(target);
        }
      }
    })();

    const record: ActiveRunRecord = {
      controller,
      boundThreadId: target.thread.id,
      settlement: settlement.finally(() => {
        if (this.activeRun === record) {
          this.activeRun = null;
          this.emitState();
        }
      }),
    };

    this.activeRun = record;
    this.emitState();

    return record.settlement;
  }

  /**
   * Synchronously signals cancellation for the currently active generation.
   */
  public stop(): void {
    this.activeRun?.controller.abort();
  }

  /**
   * Synchronously signals cancellation and awaits complete settlement and persistence.
   */
  public async stopAndWait(): Promise<void> {
    const run = this.activeRun;
    if (!run) return;
    run.controller.abort();
    await run.settlement;
  }

  public clearListeners(): void {
    this.listeners.clear();
  }
}
