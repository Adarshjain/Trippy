/**
 * Shortest visiting order for a day's stops, given travel seconds between every pair.
 * Exact (Held-Karp) for up to 12 stops, nearest-neighbour + 2-opt beyond that.
 * `fixStart` keeps the first stop first; `fixEnd` keeps the last stop last.
 */
export interface OptimizeOptions {
  fixStart?: boolean;
  fixEnd?: boolean;
}

const BIG = 1e12;
const cost = (m: (number | null)[][], a: number, b: number) => m[a][b] ?? BIG;

export function pathCost(m: (number | null)[][], order: number[]) {
  let total = 0;
  for (let i = 0; i < order.length - 1; i++) total += cost(m, order[i], order[i + 1]);
  return total;
}

function heldKarp(m: (number | null)[][], fixStart: boolean, fixEnd: boolean): number[] {
  const n = m.length;
  const full = 1 << n;
  const dp = new Float64Array(full * n).fill(Infinity);
  const prev = new Int8Array(full * n).fill(-1);
  for (let i = 0; i < n; i++) if (!fixStart || i === 0) dp[(1 << i) * n + i] = 0;
  for (let mask = 1; mask < full; mask++) {
    for (let last = 0; last < n; last++) {
      const cur = dp[mask * n + last];
      if (cur === Infinity) continue;
      for (let next = 0; next < n; next++) {
        if (mask & (1 << next)) continue;
        const nm = mask | (1 << next);
        // The fixed last stop may only be visited once everything else has been.
        if (fixEnd && next === n - 1 && nm !== full - 1) continue;
        const c = cur + cost(m, last, next);
        if (c < dp[nm * n + next]) {
          dp[nm * n + next] = c;
          prev[nm * n + next] = last;
        }
      }
    }
  }
  let end = fixEnd ? n - 1 : 0;
  if (!fixEnd) for (let i = 1; i < n; i++) if (dp[(full - 1) * n + i] < dp[(full - 1) * n + end]) end = i;
  const order: number[] = [];
  let mask = full - 1;
  let cur = end;
  while (cur !== -1) {
    order.push(cur);
    const p = prev[mask * n + cur];
    mask ^= 1 << cur;
    cur = p;
  }
  return order.reverse();
}

function twoOpt(m: (number | null)[][], fixStart: boolean, fixEnd: boolean): number[] {
  const n = m.length;
  // Nearest neighbour from the first stop.
  const order = [0];
  const left = new Set(Array.from({ length: n - 1 }, (_, i) => i + 1));
  if (fixEnd) left.delete(n - 1);
  while (left.size) {
    const last = order[order.length - 1];
    let best = -1;
    for (const c of left) if (best === -1 || cost(m, last, c) < cost(m, last, best)) best = c;
    order.push(best);
    left.delete(best);
  }
  if (fixEnd) order.push(n - 1);
  const lo = fixStart ? 1 : 0;
  const hi = fixEnd ? n - 2 : n - 1;
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = lo; i < hi; i++) {
      for (let j = i + 1; j <= hi; j++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (pathCost(m, candidate) + 1e-6 < pathCost(m, order)) {
          order.splice(0, n, ...candidate);
          improved = true;
        }
      }
    }
  }
  return order;
}

/** Returns the stop indices in their best visiting order. */
export function optimizeOrder(matrix: (number | null)[][], opts: OptimizeOptions = {}): number[] {
  const n = matrix.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const fixStart = opts.fixStart ?? true;
  const fixEnd = opts.fixEnd ?? false;
  const best = n <= 12 ? heldKarp(matrix, fixStart, fixEnd) : twoOpt(matrix, fixStart, fixEnd);
  const identity = Array.from({ length: n }, (_, i) => i);
  // Never return something worse than what the user already has.
  return pathCost(matrix, best) + 1e-6 < pathCost(matrix, identity) ? best : identity;
}
