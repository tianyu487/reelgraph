/**
 * Orthogonal routing around obstacles (connector `route: 'auto'`).
 *
 * The obstacles are boxes grown by `margin`. Candidate lines run along every grown edge and through the ports; the
 * route is the cheapest walk along those lines from a port of the start to a port of the end, never through a grown
 * box: its length plus `bendCost` mm for every turn (Dijkstra over (point, heading) states). A port is the middle of a
 * side of an end's box (each side it may leave by), stepped out by `margin` so the first and last legs leave square.
 * The result is exact for these candidate lines: among all routes made of them it has the least cost.
 */

export interface RBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export type Side = 'left' | 'right' | 'top' | 'bottom';
export interface Port {
  /** On the outline. */
  at: [number, number];
  /** Which way it leaves. */
  side: Side;
  /** Where the first leg ends (default `margin` out of `at`): for an outline inside its box, beyond the box. */
  stub?: [number, number];
}
const DIR: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
const HEAD = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** The ports of a box: the middle of each side asked for. */
export function portsOf(b: RBox, sides: readonly Side[] = ['left', 'right', 'top', 'bottom']): Port[] {
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const at: Record<Side, [number, number]> = { left: [b.x0, cy], right: [b.x1, cy], top: [cx, b.y0], bottom: [cx, b.y1] };
  return sides.map((side) => ({ at: at[side], side }));
}

/** Does the open segment p–q (horizontal or vertical) pass through the inside of b? */
function crosses(p: [number, number], q: [number, number], b: RBox): boolean {
  const e = 1e-9;
  if (Math.abs(p[1] - q[1]) < e) {
    const y = p[1];
    if (!(y > b.y0 + e && y < b.y1 - e)) return false;
    return Math.max(p[0], q[0]) > b.x0 + e && Math.min(p[0], q[0]) < b.x1 - e;
  }
  const x = p[0];
  if (!(x > b.x0 + e && x < b.x1 - e)) return false;
  return Math.max(p[1], q[1]) > b.y0 + e && Math.min(p[1], q[1]) < b.y1 - e;
}

class Heap {
  private a: [number, number][] = [];
  push(k: number, v: number) {
    const a = this.a;
    a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * The cheapest orthogonal route from one of `from` to one of `to` around `obstacles` (boxes not to be crossed; the
 * ends' own boxes are among them so the route does not cut back through them). Returns the points, first and last
 * on the outlines, or null when no route exists.
 */
export function orthogonalRoute(
  from: Port[],
  to: Port[],
  obstacles: RBox[],
  margin: number,
  bendCost: number,
  /** Routes drawn before (x0, y0, x1, y1 legs): running along one (closer than margin / 2) costs 4× the length. */
  busy: readonly [number, number, number, number][] = [],
): [number, number][] | null {
  const grown = obstacles.map((b) => ({ x0: b.x0 - margin, y0: b.y0 - margin, x1: b.x1 + margin, y1: b.y1 + margin }));
  const stub = (p: Port): [number, number] => p.stub ?? [p.at[0] + DIR[p.side][0] * margin, p.at[1] + DIR[p.side][1] * margin];
  const xsSet = new Set<number>();
  const ysSet = new Set<number>();
  const r = (v: number) => Math.round(v * 1e9) / 1e9;
  for (const g of grown) {
    xsSet.add(r(g.x0)).add(r(g.x1));
    ysSet.add(r(g.y0)).add(r(g.y1));
  }
  for (const p of [...from, ...to]) {
    const s = stub(p);
    xsSet.add(r(s[0]));
    ysSet.add(r(s[1]));
  }
  // beside each earlier route, a lane of its own `margin` off it
  const legs = busy.filter(([x0, y0, x1, y1]) => Math.abs(x0 - x1) < 1e-9 || Math.abs(y0 - y1) < 1e-9);
  for (const [x0, y0, x1, y1] of legs) {
    if (Math.abs(y0 - y1) < 1e-9) ysSet.add(r(y0 - margin)).add(r(y0 + margin));
    else xsSet.add(r(x0 - margin)).add(r(x0 + margin));
  }
  /** How much of the leg a–b runs along an earlier route. */
  const along = (a: [number, number], b: [number, number]) => {
    let s0 = 0;
    const near = margin / 2;
    for (const [x0, y0, x1, y1] of legs) {
      if (Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(y0 - y1) < 1e-9 && Math.abs(a[1] - y0) < near)
        s0 += Math.max(0, Math.min(Math.max(a[0], b[0]), Math.max(x0, x1)) - Math.max(Math.min(a[0], b[0]), Math.min(x0, x1)));
      else if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(x0 - x1) < 1e-9 && Math.abs(a[0] - x0) < near)
        s0 += Math.max(0, Math.min(Math.max(a[1], b[1]), Math.max(y0, y1)) - Math.max(Math.min(a[1], b[1]), Math.min(y0, y1)));
    }
    return s0;
  };
  const xs = [...xsSet].sort((a, b) => a - b);
  const ys = [...ysSet].sort((a, b) => a - b);
  const W = xs.length;
  const H = ys.length;
  const id = (i: number, j: number) => j * W + i;
  // a grid point is usable when it is not inside a grown box
  const free = new Uint8Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const x = xs[i];
      const y = ys[j];
      free[id(i, j)] = grown.some((g) => x > g.x0 + 1e-9 && x < g.x1 - 1e-9 && y > g.y0 + 1e-9 && y < g.y1 - 1e-9) ? 0 : 1;
    }
  const ok = (a: [number, number], b: [number, number]) => !grown.some((g) => crosses(a, b, g));
  // the short leg out of a port runs through its own box's margin: only the other boxes may not be crossed
  const stubOk = (p: Port, s: [number, number]) =>
    !grown.some((g, k) => {
      const b = obstacles[k];
      const own = p.at[0] >= b.x0 - 1e-9 && p.at[0] <= b.x1 + 1e-9 && p.at[1] >= b.y0 - 1e-9 && p.at[1] <= b.y1 + 1e-9;
      return !own && crosses(p.at, s, g);
    });
  const index = (p: [number, number]) => id(xs.indexOf(r(p[0])), ys.indexOf(r(p[1])));
  // states: grid point × heading (0 +x, 1 −x, 2 +y, 3 −y)
  const N = W * H * 4;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const heap = new Heap();
  const headOf = (s: Side) => ({ right: 0, left: 1, bottom: 2, top: 3 })[s];
  for (const p of from) {
    const s = stub(p);
    const k = index(s);
    if (k < 0 || !free[k] || !stubOk(p, s)) continue;
    const st = k * 4 + headOf(p.side);
    if (margin < dist[st]) {
      dist[st] = margin;
      prev[st] = -2 - from.indexOf(p);
      heap.push(margin, st);
    }
  }
  const goals = new Map<number, Port[]>();
  for (const p of to) {
    const s = stub(p);
    const k = index(s);
    if (k < 0 || !free[k] || !stubOk(p, s)) continue;
    goals.set(k, [...(goals.get(k) ?? []), p]);
  }
  let best = Infinity;
  let bestState = -1;
  let bestPort: Port | null = null;
  for (let e = heap.pop(); e; e = heap.pop()) {
    const [d, st] = e;
    if (d > dist[st] || d >= best) continue;
    const k = st >> 2;
    const h = st & 3;
    const i = k % W;
    const j = (k - i) / W;
    const here: [number, number] = [xs[i], ys[j]];
    // arriving: the last leg must come into the port against its side's direction (from outside), one turn
    // counted if the heading differs
    for (const p of goals.get(k) ?? []) {
      const into = headOf(({ left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as Record<Side, Side>)[p.side]);
      const total = d + margin + (h === into ? 0 : bendCost);
      if (total < best) {
        best = total;
        bestState = st;
        bestPort = p;
      }
    }
    for (let nh = 0; nh < 4; nh++) {
      // no going straight back
      if ((h ^ 1) === nh) continue;
      const [dx, dy] = HEAD[nh];
      const ni = i + dx;
      const nj = j + dy;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nk = id(ni, nj);
      if (!free[nk]) continue;
      const there: [number, number] = [xs[ni], ys[nj]];
      if (!ok(here, there)) continue;
      const nd = d + Math.abs(there[0] - here[0]) + Math.abs(there[1] - here[1]) + 4 * along(here, there) + (nh === h ? 0 : bendCost);
      const ns = nk * 4 + nh;
      if (nd < dist[ns] - 1e-12) {
        dist[ns] = nd;
        prev[ns] = st;
        heap.push(nd, ns);
      }
    }
  }
  if (bestState < 0 || !bestPort) return null;
  const pts: [number, number][] = [bestPort.at];
  let st = bestState;
  let start = -1;
  for (;;) {
    const k = st >> 2;
    const i = k % W;
    pts.push([xs[i], ys[(k - i) / W]]);
    const pv = prev[st];
    if (pv < -1) {
      start = -2 - pv;
      break;
    }
    st = pv;
  }
  pts.push(from[start].at);
  pts.reverse();
  // drop points where the route goes straight on
  const out: [number, number][] = [pts[0]];
  for (let k = 1; k < pts.length - 1; k++) {
    const a = out[out.length - 1];
    const b = pts[k];
    const c = pts[k + 1];
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) continue;
    const collinear = (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(b[0] - c[0]) < 1e-9) || (Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(b[1] - c[1]) < 1e-9);
    if (!collinear) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
