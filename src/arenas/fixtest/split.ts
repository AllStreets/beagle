import { createHash } from 'node:crypto';

export const SHARES: Record<string, number> = { breeding: .55, race: .25, sealed: .2 };

const bucket = (s: string) => createHash('sha1').update(s).digest().readUInt32BE(0) % 100;

// Whole functions are dealt out, biggest first and then in an order fixed by their hash, each to the
// split furthest below its share, so no function key lands in two splits and the shares come out near SHARES.
export function splitByFunction(keys: string[]): Map<string, string> {
  const byFn = new Map<string, number>();
  for (const k of keys) byFn.set(k, (byFn.get(k) ?? 0) + 1);
  const have: Record<string, number> = Object.fromEntries(Object.keys(SHARES).map(s => [s, 0]));
  const splitOfFn = new Map<string, string>();
  for (const [fn, n] of [...byFn.entries()].sort((a, b) => b[1] - a[1] || bucket(a[0]) - bucket(b[0]) || a[0].localeCompare(b[0]))) {
    const s = Object.keys(SHARES).sort((a, b) => (have[a] - SHARES[a] * keys.length) - (have[b] - SHARES[b] * keys.length))[0];
    splitOfFn.set(fn, s); have[s] += n;
  }
  return splitOfFn;
}
