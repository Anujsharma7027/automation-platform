export const TRIGGER_POLL_QUEUE = 'trigger-poll';
export const WORKFLOW_RUN_QUEUE = 'workflow-runs';

export interface TriggerPollJob { workflowId: string }
export interface WorkflowRunJob { runId: string; recoveryToken?: string }

/** Prevents invalid or accidentally extreme worker settings from exhausting a process. */
export function workerConcurrency(value: string | undefined, fallback = 25): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(100, Math.max(1, parsed));
}
