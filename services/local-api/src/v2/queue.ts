import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { V2Store } from "./store.js";
import type {
  JobKind,
  QueueLimits,
  QueueReason,
  QueueSnapshot,
  ResourceClass,
  V2Job
} from "./types.js";

export interface JobExecutionContext {
  readonly jobId: string;
  readonly signal: AbortSignal;
  isCancelled: () => boolean;
  update: (patch: {
    progress?: number | undefined;
    stage?: string | undefined;
    message?: string | null | undefined;
    error?: string | null | undefined;
    resultJson?: string | null | undefined;
  }) => void;
  fail: (patch: {
    stage?: string | undefined;
    error: string;
    message?: string | null | undefined;
  }) => void;
  complete: (patch: {
    stage?: string | undefined;
    message?: string | null | undefined;
    resultJson?: string | null | undefined;
  }) => void;
}

export type JobRunner = (ctx: JobExecutionContext) => Promise<void>;
export type RetryRunnerFactory = (job: V2Job) => JobRunner | null;

export interface EnqueueJobInput {
  projectId: string | null;
  projectTitle?: string | null | undefined;
  channelId?: string | null | undefined;
  kind: JobKind;
  resourceClass: ResourceClass;
  conflictKey: string | null;
  stage: string;
  progress?: number | undefined;
  message?: string | null | undefined;
  resultJson?: string | null | undefined;
  payloadJson?: string | null | undefined;
}

/**
 * Deterministic in-process resource-aware job scheduler backed by `v2_jobs`.
 *
 * Rules evaluated on every enqueue, completion, failure, cancel, and limit change:
 * - If a queued job shares `conflictKey` with a currently running job -> stays `queued` with `queueReason: "project_conflict"`.
 * - Else if its resource class slot is full (`runningHeavy >= maxHeavy` or `runningLight >= maxLight`) -> stays `queued` with `queueReason: "resource_limit"`.
 * - Otherwise -> starts immediately (`status: "running"`, `queueReason: null`).
 */
export class SmartJobQueue {
  private closed = false;
  private pumping = false;
  private repump = false;
  private readonly handlers = new Map<string, JobRunner>();
  private readonly abortControllers = new Map<string, AbortController>();
  private readonly activePromises = new Map<string, Promise<void>>();
  private readonly retryFactories = new Map<JobKind, RetryRunnerFactory>();

  constructor(private readonly store: V2Store) {}

  registerRetryFactory(kind: JobKind, factory: RetryRunnerFactory): void {
    this.retryFactories.set(kind, factory);
  }

  getLimits(): QueueLimits {
    return this.store.getQueueLimits();
  }

  updateLimits(patch: { maxHeavy?: number | undefined; maxLight?: number | undefined }): QueueSnapshot {
    this.store.updateQueueLimits(patch);
    this.pump();
    return this.getSnapshot();
  }

  getSnapshot(): QueueSnapshot {
    return {
      limits: this.getLimits(),
      running: this.store.listJobsByStatus(["running"], "desc", 50),
      queued: this.store.listJobsByStatus(["queued"], "asc", 100),
      recent: this.store.listJobsByStatus(["completed", "failed", "cancelled"], "desc", 30)
    };
  }

  enqueue(input: EnqueueJobInput, runner: JobRunner): V2Job {
    const job = this.store.createJob({
      projectId: input.projectId,
      projectTitle: input.projectTitle ?? null,
      channelId: input.channelId ?? null,
      kind: input.kind,
      resourceClass: input.resourceClass,
      conflictKey: input.conflictKey,
      queueReason: null,
      status: "queued",
      progress: input.progress ?? 0,
      stage: input.stage,
      message: input.message ?? null,
      resultJson: input.resultJson ?? null,
      payloadJson: input.payloadJson ?? null
    });
    this.handlers.set(job.id, runner);
    this.pump();
    return this.store.getJob(job.id) ?? job;
  }

  pump(): void {
    if (this.closed) return;
    if (this.pumping) {
      this.repump = true;
      return;
    }

    this.pumping = true;
    try {
      do {
        this.repump = false;
        const limits = this.getLimits();
        const running = this.store.listJobsByStatus(["running"], "asc", 100);
        const queued = this.store.listJobsByStatus(["queued"], "asc", 200);

        let runningHeavy = 0;
        let runningLight = 0;
        const activeConflictKeys = new Set<string>();

        for (const r of running) {
          if (r.resourceClass === "heavy") runningHeavy++;
          else runningLight++;
          if (r.conflictKey) activeConflictKeys.add(r.conflictKey);
        }

        for (const job of queued) {
          const runner = this.handlers.get(job.id);
          const hasConflict = Boolean(job.conflictKey && activeConflictKeys.has(job.conflictKey));
          const slotFull = job.resourceClass === "heavy"
            ? runningHeavy >= limits.maxHeavy
            : runningLight >= limits.maxLight;

          if (hasConflict) {
            this.setQueueReason(job, "project_conflict");
            continue;
          }
          if (slotFull) {
            this.setQueueReason(job, "resource_limit");
            continue;
          }
          if (!runner) {
            // No in-memory runner (e.g., job left over from previous process)
            continue;
          }

          this.store.updateJob(job.id, { status: "running", queueReason: null });
          if (job.resourceClass === "heavy") runningHeavy++;
          else runningLight++;
          if (job.conflictKey) activeConflictKeys.add(job.conflictKey);

          this.handlers.delete(job.id);
          this.startJob(job.id, runner);
        }
      } while (this.repump && !this.closed);
    } finally {
      this.pumping = false;
    }
  }

  private setQueueReason(job: V2Job, reason: QueueReason): void {
    if (job.queueReason !== reason) {
      this.store.updateJob(job.id, { queueReason: reason });
    }
  }

  private startJob(jobId: string, runner: JobRunner): void {
    const controller = new AbortController();
    this.abortControllers.set(jobId, controller);

    let finalized = false;
    const isCancelled = () => this.closed || controller.signal.aborted || this.store.getJob(jobId)?.status === "cancelled";

    const ctx: JobExecutionContext = {
      jobId,
      signal: controller.signal,
      isCancelled,
      update: (patch) => {
        if (finalized || isCancelled()) return;
        this.store.updateJob(jobId, {
          progress: patch.progress,
          stage: patch.stage,
          message: patch.message,
          error: patch.error,
          resultJson: patch.resultJson
        });
      },
      fail: (patch) => {
        if (finalized || isCancelled()) return;
        finalized = true;
        this.store.updateJob(jobId, {
          status: "failed",
          queueReason: null,
          stage: patch.stage,
          error: patch.error,
          message: patch.message
        });
      },
      complete: (patch) => {
        if (finalized || isCancelled()) return;
        finalized = true;
        this.store.updateJob(jobId, {
          status: "completed",
          queueReason: null,
          progress: 100,
          stage: patch.stage,
          message: patch.message,
          resultJson: patch.resultJson
        });
      }
    };

    const promise = (async () => {
      try {
        await runner(ctx);
        if (!finalized && !isCancelled()) {
          const current = this.store.getJob(jobId);
          if (current && current.status === "running") {
            this.store.updateJob(jobId, {
              status: "completed",
              queueReason: null,
              progress: 100
            });
          }
        }
      } catch (err) {
        if (!finalized && !isCancelled()) {
          this.store.updateJob(jobId, {
            status: "failed",
            queueReason: null,
            error: err instanceof Error ? err.message : "job_failed"
          });
        }
      } finally {
        this.abortControllers.delete(jobId);
        this.activePromises.delete(jobId);
        if (!this.closed) {
          this.pump();
        }
      }
    })();

    this.activePromises.set(jobId, promise);
  }

  cancel(jobId: string): V2Job {
    const job = this.store.getJob(jobId);
    if (!job) throw new WorkspaceError(404, "job_not_found");
    if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      return job;
    }

    const language = this.store.getSettings().language;
    const stage = language === "tr" ? "İptal edildi" : "Cancelled";

    this.handlers.delete(jobId);
    const controller = this.abortControllers.get(jobId);
    if (controller) {
      controller.abort();
      this.abortControllers.delete(jobId);
    }

    const updated = this.store.updateJob(jobId, {
      status: "cancelled",
      queueReason: null,
      stage
    })!;

    this.pump();
    return updated;
  }

  retry(jobId: string): V2Job {
    const job = this.store.getJob(jobId);
    if (!job) throw new WorkspaceError(404, "job_not_found");
    if (job.status !== "failed" && job.status !== "cancelled") {
      throw new WorkspaceError(400, "job_not_retryable");
    }

    const factory = this.retryFactories.get(job.kind);
    if (!factory) {
      throw new WorkspaceError(400, "job_retry_unsupported");
    }
    const runner = factory(job);
    if (!runner) {
      throw new WorkspaceError(400, "job_retry_unavailable");
    }

    const language = this.store.getSettings().language;
    return this.enqueue(
      {
        projectId: job.projectId,
        projectTitle: job.projectTitle,
        channelId: job.channelId,
        kind: job.kind,
        resourceClass: job.resourceClass,
        conflictKey: job.conflictKey,
        stage: language === "tr" ? "Yeniden kuyruğa alındı" : "Re-queued for retry",
        progress: 0,
        message: job.message,
        resultJson: job.resultJson,
        payloadJson: job.payloadJson
      },
      runner
    );
  }

  async close(): Promise<void> {
    this.closed = true;
    this.handlers.clear();
    for (const controller of this.abortControllers.values()) {
      controller.abort();
    }
    this.abortControllers.clear();
    if (this.activePromises.size > 0) {
      await Promise.allSettled([...this.activePromises.values()]);
    }
  }
}

const queuesByStore = new WeakMap<V2Store, SmartJobQueue>();

export function getQueueForStore(store: V2Store): SmartJobQueue {
  let queue = queuesByStore.get(store);
  if (!queue) {
    queue = new SmartJobQueue(store);
    queuesByStore.set(store, queue);
  }
  return queue;
}
