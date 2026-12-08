"""Reference values for tests/significance.test.ts: two-sample tests and P-value adjustments.

Run: python3 -I tests/numeric/significance.py > tests/numeric/significance.json

- t tests: scipy.stats.ttest_ind (equal_var False / True) and ttest_rel, cross-checked here against
  the t tail written with mpmath's regularized incomplete beta at 40 digits.
- Mann–Whitney U: scipy.stats.mannwhitneyu with method='exact' (no ties, n ≤ 50) or
  method='asymptotic', use_continuity=True. Exact P values are also counted here with Python
  integers (the classic recurrence f(m, n, u) = f(m−1, n, u−n) + f(m, n−1, u)), and the reference is
  that exact count, so scipy's floating-point build-up does not set the tolerance.
- Adjustments (Bonferroni, Holm, Benjamini–Hochberg): computed here by hand from their definitions
  (statsmodels' multipletests is not installed), with a few cases written out on paper as well.
The example figure's data (examples/figures/data/treatment.csv) are tested end to end as well.
Samples are drawn with a seeded generator; inputs are doubles and round-trip through JSON exactly.
"""
import json
from fractions import Fraction
from functools import lru_cache

import mpmath as mp
import numpy as np
from scipy import stats

mp.mp.dps = 40
rng = np.random.default_rng(20261208)


def t_sf(t, nu):
    t = mp.mpf(t)
    nu = mp.mpf(nu)
    tail = mp.betainc(nu / 2, mp.mpf(1) / 2, 0, nu / (nu + t * t), regularized=True) / 2
    return tail if t > 0 else 1 - tail


def t_p(t, nu, alt):
    if alt == 'less':
        return t_sf(-t, nu)
    if alt == 'greater':
        return t_sf(t, nu)
    return min(mp.mpf(1), 2 * t_sf(abs(t), nu))


def close(a, b, rel=1e-11, abs_=1e-15):
    return abs(a - b) <= max(abs_, rel * abs(b))


@lru_cache(maxsize=None)
def f(m, n, u):
    """Arrangements of m and n values with U = u (number of (x, y) pairs with x > y)."""
    if u < 0 or u > m * n:
        return 0
    if m == 0 or n == 0:
        return 1 if u == 0 else 0
    return f(m - 1, n, u - n) + f(m, n - 1, u)


def exact_sf(u, m, n):
    total = sum(f(m, n, k) for k in range(m * n + 1))
    tail = sum(f(m, n, k) for k in range(int(u), m * n + 1))
    return Fraction(tail, total)


def sample(n, kind):
    if kind == 'normal':
        return list(rng.normal(10, 2, n))
    if kind == 'wide':
        return list(rng.normal(12, 6, n))
    if kind == 'ties':
        return list(np.round(rng.normal(5, 1.5, n)))
    if kind == 'shift':
        return list(rng.normal(14, 2, n))
    if kind == 'far':
        return list(rng.normal(30, 1, n))
    raise ValueError(kind)


cases = []
plans = [
    (2, 2, 'normal', 'normal'), (2, 3, 'normal', 'wide'), (3, 3, 'normal', 'shift'), (3, 8, 'normal', 'wide'),
    (5, 5, 'normal', 'normal'), (5, 7, 'normal', 'shift'), (6, 6, 'ties', 'ties'), (7, 4, 'wide', 'normal'),
    (8, 8, 'normal', 'shift'), (10, 12, 'normal', 'wide'), (12, 10, 'ties', 'ties'), (15, 15, 'normal', 'far'),
    (20, 25, 'normal', 'shift'), (30, 30, 'wide', 'normal'), (40, 45, 'normal', 'shift'), (50, 50, 'normal', 'shift'),
    (50, 50, 'normal', 'far'), (51, 20, 'normal', 'shift'), (60, 70, 'ties', 'ties'), (100, 80, 'normal', 'wide'),
    (9, 9, 'normal', 'far'), (4, 4, 'normal', 'far'),
]
for n1, n2, k1, k2 in plans:
    a = [float(x) for x in sample(n1, k1)]
    b = [float(x) for x in sample(n2, k2)]
    for alt in ('two-sided', 'less', 'greater'):
        out = {'a': a, 'b': b, 'alternative': alt}
        w = stats.ttest_ind(a, b, equal_var=False, alternative=alt)
        s = stats.ttest_ind(a, b, equal_var=True, alternative=alt)
        out['welch'] = {'t': float(w.statistic), 'df': float(w.df), 'p': float(w.pvalue)}
        out['student'] = {'t': float(s.statistic), 'df': float(s.df), 'p': float(s.pvalue)}
        for name in ('welch', 'student'):
            r = out[name]
            assert close(float(t_p(r['t'], r['df'], alt)), r['p']), (name, r)
        if n1 == n2:
            pr = stats.ttest_rel(a, b, alternative=alt)
            out['paired'] = {'t': float(pr.statistic), 'df': float(pr.df), 'p': float(pr.pvalue)}
            assert close(float(t_p(pr.statistic, pr.df, alt)), float(pr.pvalue))
        ties = len(set(a + b)) < n1 + n2
        exact = not ties and n1 <= 50 and n2 <= 50
        mw = stats.mannwhitneyu(a, b, alternative=alt, method='exact' if exact else 'asymptotic', use_continuity=True)
        p = float(mw.pvalue)
        if exact:
            U1 = float(mw.statistic)
            U = U1 if alt == 'greater' else n1 * n2 - U1 if alt == 'less' else max(U1, n1 * n2 - U1)
            fac = 1 if alt != 'two-sided' else 2
            p_exact = min(Fraction(1), fac * exact_sf(U, n1, n2))
            assert close(float(p_exact), p, rel=1e-8), (p_exact, p)
            p = float(p_exact)
        out['mannwhitney'] = {'U': float(mw.statistic), 'p': p, 'method': 'exact' if exact else 'asymptotic'}
        cases.append(out)


def holm(ps):
    m = len(ps)
    order = sorted(range(m), key=lambda i: ps[i])
    out = [0.0] * m
    run = 0.0
    for k, i in enumerate(order):
        run = max(run, (m - k) * ps[i])
        out[i] = min(1.0, run)
    return out


def bh(ps):
    m = len(ps)
    order = sorted(range(m), key=lambda i: ps[i])
    out = [0.0] * m
    run = float('inf')
    for k in range(m - 1, -1, -1):
        i = order[k]
        run = min(run, ps[i] * m / (k + 1))
        out[i] = min(1.0, run)
    return out


adjust = []
for ps in ([0.01, 0.04, 0.03], [0.001, 0.2, 0.012, 0.04, 0.5], [0.3], [0.04, 0.04, 0.04], [0.5, 0.6, 0.0001, 0.02],
           list(map(float, rng.uniform(0, 0.1, 8)))):
    adjust.append({'p': ps, 'bonferroni': [min(1.0, p * len(ps)) for p in ps], 'holm': holm(ps), 'bh': bh(ps)})
# worked by hand: p = (0.01, 0.04, 0.03), m = 3
#   Holm: sorted 0.01·3 = 0.03, 0.03·2 = 0.06, 0.04·1 = 0.04 → max-accumulate 0.03, 0.06, 0.06
#   BH:   0.04·3/3 = 0.04, 0.03·3/2 = 0.045, 0.01·3/1 = 0.03 → min from the top: 0.04, 0.04, 0.03
hand = {'p': [0.01, 0.04, 0.03], 'holm': [0.03, 0.06, 0.06], 'bh': [0.03, 0.04, 0.04], 'bonferroni': [0.03, 0.12, 0.09]}
for k in ('holm', 'bh', 'bonferroni'):
    assert all(abs(x - y) < 1e-15 for x, y in zip(adjust[0][k], hand[k])), k

# the example figure's data (examples/figures/data/treatment.csv): every pair, Welch and Mann–Whitney, Holm
import csv as _csv
import pathlib
rows = [r for r in _csv.reader(l for l in (pathlib.Path(__file__).parents[4] / 'examples/figures/data/treatment.csv').read_text().splitlines() if not l.startswith('#'))][1:]
by = {}
for g, _subj, mass, _pos in rows:
    by.setdefault(g, []).append(float(mass))
treatment = {}
pairs = [('ctrl', 'low'), ('ctrl', 'high'), ('low', 'high')]
for test in ('welch', 'mannwhitney'):
    raw = []
    for a, b in pairs:
        if test == 'welch':
            raw.append(float(stats.ttest_ind(by[a], by[b], equal_var=False).pvalue))
        else:
            assert len(set(by[a] + by[b])) == len(by[a]) + len(by[b])
            raw.append(float(stats.mannwhitneyu(by[a], by[b], method='exact').pvalue))
    treatment[test] = {'pairs': pairs, 'p': raw, 'holm': holm(raw), 'bonferroni': [min(1.0, p * 3) for p in raw]}

print(json.dumps({'cases': cases, 'adjust': adjust, 'hand': hand, 'treatment': treatment}))
