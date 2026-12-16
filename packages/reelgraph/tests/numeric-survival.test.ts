/**
 * Kaplan–Meier, log-rank and the incomplete gamma function against scipy and mpmath
 * (tests/numeric/survival.py writes survival.json).
 */
import { describe, expect, it } from 'vitest';
import { chi2Sf, gammaQ, kaplanMeier, logRank } from '../src/core/numeric/survival';
import ref from './numeric/survival.json';

describe('incomplete gamma', () => {
  it('Q(a, x) within 1e-13 (relative) of mpmath', () => {
    for (const [a, x, q] of ref.gamma) expect(Math.abs(gammaQ(a, x) - q) / q, `Q(${a}, ${x})`).toBeLessThan(1e-13);
    // χ²₁ at 3.841458820694124 is P = 0.05
    expect(chi2Sf(3.841458820694124, 1)).toBeCloseTo(0.05, 13);
  });
});

describe('Kaplan–Meier', () => {
  it('the estimate at every event time equals scipy’s ecdf survival function', () => {
    for (const r of ref.km) {
      const km = kaplanMeier(r.t, r.e);
      // scipy lists every distinct time (censored ones too, where S does not change): S just after each
      const at = (t: number) => {
        let s = 1;
        km.times.forEach((u, i) => {
          if (u <= t) s = km.survival[i];
        });
        return s;
      };
      r.q.forEach((t, i) => expect(Math.abs(at(t) - r.s[i]), `S(${t})`).toBeLessThan(1e-14));
      // and every event time of ours is one of scipy's
      for (const t of km.times) expect(r.q).toContain(t);
    }
  });
  it('censored rows stay at risk at their own time; ties handled together', () => {
    // times 1, 2(event), 2(censored), 3: at t = 2, 3 at risk, 1 event → S = 1 · (1 − 1/3) after t = 1's event 1 − 1/4
    const km = kaplanMeier([1, 2, 2, 3], [1, 1, 0, 1]);
    expect(km.times).toEqual([1, 2, 3]);
    expect(km.survival[0]).toBe(0.75);
    expect(km.survival[1]).toBeCloseTo(0.75 * (2 / 3), 15);
    expect(km.survival[2]).toBe(0);
    expect(km.censored).toEqual([{ t: 2, s: km.survival[1] }]);
  });
});

describe('log-rank', () => {
  it('two groups: χ² and P as scipy.stats.logrank', () => {
    for (const r of ref.lr2) {
      const out = logRank([{ time: r.a[0], event: r.a[1] }, { time: r.b[0], event: r.b[1] }]);
      expect(out.df).toBe(1);
      expect(Math.abs(out.chi2 - r.chi2) / r.chi2).toBeLessThan(1e-12);
      expect(Math.abs(out.p - r.p) / r.p).toBeLessThan(1e-11);
    }
  });
  it('three groups: the k-sample statistic, df 2', () => {
    const out = logRank(ref.lr3.groups.map(([time, event]) => ({ time, event })));
    expect(out.df).toBe(2);
    expect(Math.abs(out.chi2 - ref.lr3.chi2) / ref.lr3.chi2).toBeLessThan(1e-12);
    expect(Math.abs(out.p - ref.lr3.p) / ref.lr3.p).toBeLessThan(1e-11);
  });
});
