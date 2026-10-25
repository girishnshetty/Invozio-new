let draining = false;
const work = new Set<Promise<unknown>>(),
  hooks = new Set<() => void | Promise<void>>();
export const isDraining = () => draining;
export function beginDrain() {
  draining = true;
}
export function trackWork<T>(promise: Promise<T>) {
  work.add(promise);
  promise.then(
    () => work.delete(promise),
    () => work.delete(promise),
  );
  return promise;
}
export function onDrain(hook: () => void | Promise<void>) {
  hooks.add(hook);
  return () => hooks.delete(hook);
}
export async function drainWork() {
  while (work.size) await Promise.allSettled([...work]);
  const results = await Promise.allSettled(
    [...hooks].map((h) => Promise.resolve().then(h)),
  );
  if (results.some((r) => r.status === 'rejected'))
    throw new Error('Background shutdown hook failed.');
}
export const backgroundCount = () => work.size;
