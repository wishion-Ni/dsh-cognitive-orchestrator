import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {captureConsultProcess} from '../consult/capture.ts';
import {cancelFirst} from '../consult/cancellation.ts';

// Shared bounded subprocess primitive. Callers supply a trusted-host plan;
// neither dco_delegate nor /dco consult may select executable, argv or env.
export type ClaudeLaunchPlan = {
  executable: string;
  argv: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: Buffer;
  stdoutLimit: number;
  stderrLimit: number;
  deadlineMs: number;
  cleanupMs: number;
  signal?: AbortSignal;
};

export async function launchClaude(plan: ClaudeLaunchPlan) {
  const child = spawn(plan.executable, [...plan.argv], {
    shell: false,
    cwd: plan.cwd,
    env: plan.env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const started = performance.now();
  const stop = new AbortController();
  const cancel = () => stop.abort(plan.signal?.reason);
  let pending: ReturnType<typeof captureConsultProcess>;
  plan.signal?.addEventListener('abort', cancel, {once: true});
  if (plan.signal?.aborted) cancel();
  try {
    try {
      pending = captureConsultProcess(child, {
        stdoutLimit: plan.stdoutLimit,
        stderrLimit: plan.stderrLimit,
        deadlineMs: plan.deadlineMs,
        cleanupMs: plan.cleanupMs,
        signal: stop.signal,
        authorize: () => true,
      });
    } catch {
      child.on('error', () => {});
      try { child.kill(); } catch {}
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      throw Error('capture unavailable');
    }
    try {
      child.stdin!.end(plan.input);
    } catch {
      cancelFirst(stop, 'stdin_failure', started, 'unknown', 'unknown', 'process');
    }
    return await pending;
  } finally {
    plan.signal?.removeEventListener('abort', cancel);
  }
}
