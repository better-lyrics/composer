import { optionalNumber, requiredString, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";

// Work longer than one bridge call (60 s) runs as a job: a tool starts it and
// returns its id, and wait_for_job waits on it in pieces the bridge allows.

// -- Types --------------------------------------------------------------------

type JobStatus = "running" | "done" | "failed" | "cancelled";

interface JobHooks {
  /** What the job works on (a stem, a project): a running job is only reused for the same one. */
  scope?: string;
  /** What the job has done so far, read each time it is reported. */
  progress?: () => unknown;
  cancel?: () => void;
}

interface ToolJob {
  id: string;
  kind: string;
  startedAt: number;
  status: JobStatus;
  result?: unknown;
  error?: string;
  hooks: JobHooks;
  settled: Promise<void>;
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[McpBridge]";
const KEPT_JOBS = 20;
const DEFAULT_WAIT_SECONDS = 45;
const MAX_WAIT_SECONDS = 50;

// -- State --------------------------------------------------------------------

const jobs = new Map<string, ToolJob>();
let nextJobNumber = 1;

// -- Functions ----------------------------------------------------------------

function forgetOldJobs(): void {
  const finished = [...jobs.values()].filter((job) => job.status !== "running");
  for (const job of finished.slice(0, Math.max(0, jobs.size - KEPT_JOBS))) jobs.delete(job.id);
}

function runningJob(kind: string, scope?: string): ToolJob | null {
  return (
    [...jobs.values()].find(
      (job) =>
        job.kind === kind && job.status === "running" && (scope === undefined || (job.hooks.scope ?? "") === scope),
    ) ?? null
  );
}

/** Starts `run` as a job, or returns the job of this kind already running. */
function startJob(kind: string, run: () => Promise<unknown>, hooks: JobHooks = {}): ToolJob {
  const running = runningJob(kind, hooks.scope ?? "");
  if (running) return running;
  forgetOldJobs();
  const job: ToolJob = {
    id: `${kind}-${nextJobNumber++}`,
    kind,
    startedAt: Date.now(),
    status: "running",
    hooks,
    settled: Promise.resolve(),
  };
  job.settled = run().then(
    (result) => {
      if (job.status !== "running") return;
      job.status = "done";
      job.result = result;
    },
    (error: unknown) => {
      if (job.status !== "running") return;
      console.warn(LOG_PREFIX, `job ${job.id} failed`, error);
      job.status = "failed";
      job.error = error instanceof Error ? error.message : String(error);
    },
  );
  jobs.set(job.id, job);
  return job;
}

function jobView(job: ToolJob): Record<string, unknown> {
  const progress = job.status === "running" ? job.hooks.progress?.() : undefined;
  return {
    jobId: job.id,
    kind: job.kind,
    status: job.status,
    elapsedSeconds: Math.round((Date.now() - job.startedAt) / 1000),
    ...(progress !== undefined ? { progress } : {}),
    ...(job.result !== undefined ? { result: job.result } : {}),
    ...(job.error !== undefined ? { error: job.error } : {}),
    ...(job.status === "running" ? { next: `Call wait_for_job with jobId ${job.id}.` } : {}),
  };
}

function jobOf(args: ToolArgs): ToolJob {
  const jobId = requiredString(args, "jobId");
  const job = jobs.get(jobId);
  if (!job) throw new ToolInputError(`Unknown jobId ${jobId}. Jobs are forgotten when Composer reloads.`);
  return job;
}

// -- Tools --------------------------------------------------------------------

async function waitForJob(args: ToolArgs): Promise<unknown> {
  const job = jobOf(args);
  const seconds = optionalNumber(args, "timeoutSeconds", DEFAULT_WAIT_SECONDS, 0, MAX_WAIT_SECONDS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, seconds * 1000);
  });
  await Promise.race([job.settled, timeout]);
  clearTimeout(timer);
  return jobView(job);
}

function cancelJob(args: ToolArgs): unknown {
  const job = jobOf(args);
  if (job.status === "running") {
    job.hooks.cancel?.();
    job.status = "cancelled";
  }
  return jobView(job);
}

// -- Exports ------------------------------------------------------------------

export { cancelJob, jobView, runningJob, startJob, waitForJob };
