import { WorkspaceStorage } from './storage';
import { createRecoveryBundle, recoveryBundles } from './recovery';
import { isDraining, trackWork } from './lifecycle';
import { logEvent } from './productionHttp';

export function createMaintenance(
  storage: WorkspaceStorage,
  runJobs: () => Promise<void>,
  recoveryHours: number,
) {
  const jobs = {
    running: false,
    lastStartedAt: null as string | null,
    lastSuccessAt: null as string | null,
    lastFailureAt: null as string | null,
    consecutiveFailures: 0,
  };
  const recovery = {
    enabled: recoveryHours > 0,
    intervalHours: recoveryHours,
    running: false,
    lastSuccessAt: null as string | null,
    lastFailureAt: null as string | null,
    consecutiveFailures: 0,
  };
  let lastAttempt = 0;
  async function tick() {
    if (isDraining()) return;
    const tasks: Promise<unknown>[] = [];
    if (!jobs.running) {
      jobs.running = true;
      jobs.lastStartedAt = new Date().toISOString();
      tasks.push(
        trackWork(
          (async () => {
            try {
              await runJobs();
              jobs.lastSuccessAt = new Date().toISOString();
              jobs.consecutiveFailures = 0;
            } catch {
              jobs.lastFailureAt = new Date().toISOString();
              jobs.consecutiveFailures++;
              logEvent('scheduled_jobs_failed', { code: 'JOB_FAILURE' });
            } finally {
              jobs.running = false;
            }
          })(),
        ),
      );
    }
    if (recovery.enabled && !recovery.running) {
      const latest = recoveryBundles(storage.directory)[0];
      if (latest) recovery.lastSuccessAt = latest.createdAt;
      const time = Date.now(),
        due =
          !latest ||
          time - Date.parse(latest.createdAt) >= recoveryHours * 3600000;
      if (due && time - lastAttempt >= 300000) {
        lastAttempt = time;
        recovery.running = true;
        tasks.push(
          trackWork(
            (async () => {
              try {
                await createRecoveryBundle(storage);
                recovery.lastSuccessAt = new Date().toISOString();
                recovery.consecutiveFailures = 0;
                logEvent('recovery_completed', { includesOriginals: true });
              } catch {
                recovery.lastFailureAt = new Date().toISOString();
                recovery.consecutiveFailures++;
                logEvent('recovery_failed', { code: 'BACKUP_FAILURE' });
              } finally {
                recovery.running = false;
              }
            })(),
          ),
        );
      }
    }
    await Promise.allSettled(tasks);
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    tick,
    status: () => {
      let latest = recovery.lastSuccessAt;
      try {
        latest = recoveryBundles(storage.directory)[0]?.createdAt || latest;
      } catch {}
      return {
        jobs: { ...jobs },
        recovery: { ...recovery, lastSuccessAt: latest },
      };
    },
    start() {
      timer = setInterval(
        () =>
          void tick().catch(() =>
            logEvent('maintenance_failed', { code: 'MAINTENANCE_FAILURE' }),
          ),
        60000,
      );
      timer.unref();
      void tick().catch(() =>
        logEvent('maintenance_failed', { code: 'MAINTENANCE_FAILURE' }),
      );
    },
    stop() {
      if (timer) clearInterval(timer);
    },
  };
}
