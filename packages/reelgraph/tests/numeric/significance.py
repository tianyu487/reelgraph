"""Reference values for tests/significance.test.ts: two-sample tests and P-value adjustments.

Run: python3 -I tests/numeric/significance.py > tests/numeric/significance.json

- t tests: scipy.stats.ttest_ind (equal_var False / True) and ttest_rel, cross-checked here against
  the t tail written with mpmath's regularized incomplete beta at 40 digits.
- Mann–Whitney U: scipy.stats.mannwhitneyu with method='exact' (no ties, n ≤ 50) or
  method='asymptotic', use_continuity=True. Exact P values are also counted here with Python
  integers (the classic recurrence f(m, n, u) = f(m−1, n, u−n) + f(m, n−1, u)), and the reference is
  that exact count, so scipy's floating-point build-up does not set the tolerance.
- Wilcoxon signed-rank: scipy.stats.wilcoxon(a, b) with its defaults (zeros dropped, no continuity
  correction, method 'auto'). The reference for the exact cases is a count here with Python integers
  (subsets of 1..n with each rank sum), for the cases with ties or zero differences and n ≤ 13 an
  enumeration of all 2^n sign patterns with exact fractions, and for the normal approximation the
  formula with the tie correction in mpmath; each is checked against scipy's value first.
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


def sr_counts(n):
    c = [0] * (n * (n + 1) // 2 + 1)
    c[0] = 1
    for i in range(1, n + 1):
        for k in range(len(c) - 1, i - 1, -1):
            c[k] += c[k - i]
    return c


def wilcoxon_ref(a, b, alt):
    n = len(a)
    d = [x - y for x, y in zip(a, b)]
    nz = [x for x in d if x != 0]
    m = len(nz)
    r = stats.rankdata([abs(x) for x in nz])
    rp = Fraction(0)
    for x, rk in zip(nz, r):
        if x > 0:
            rp += Fraction(rk).limit_denominator(2)
    ties = len(set(abs(x) for x in nz)) < m
    zeros = m < n

    def combine(ge, le):
        if alt == 'greater':
            return ge
        if alt == 'less':
            return le
        return min(Fraction(1), 2 * min(ge, le))

    if n <= 50 and not ties and not zeros:
        c = sr_counts(m)
        tot = sum(c)
        ge = Fraction(sum(c[k] for k in range(len(c)) if k >= rp), tot)
        le = Fraction(sum(c[k] for k in range(len(c)) if k <= rp), tot)
        return float(rp), combine(ge, le), 'exact'
    if n <= 13:
        rr = [Fraction(x).limit_denominator(2) for x in r]
        ge = le = 0
        for mask in range(2 ** m):
            s_ = sum(rr[i] for i in range(m) if mask >> i & 1)
            ge += s_ >= rp
            le += s_ <= rp
        return float(rp), combine(Fraction(ge, 2 ** m), Fraction(le, 2 ** m)), 'permutation'
    _, t = np.unique([abs(x) for x in nz], return_counts=True)
    tie = int(sum(int(k) ** 3 - int(k) for k in t))
    se = mp.sqrt((mp.mpf(m) * (m + 1) * (2 * m + 1) - mp.mpf(tie) / 2) / 24)
    z = (mp.mpf(rp.numerator) / rp.denominator - mp.mpf(m) * (m + 1) / 4) / se
    sf = lambda x: mp.erfc(x / mp.sqrt(2)) / 2
    p = sf(z) if alt == 'greater' else sf(-z) if alt == 'less' else min(mp.mpf(1), 2 * sf(abs(z)))
    return float(rp), p, 'asymptotic'


wilcoxon = []
wrng = np.random.default_rng(20261209)  # its own stream: the other cases keep their inputs
wplans = [(1, 'normal'), (3, 'normal'), (5, 'normal'), (6, 'normal'), (8, 'shift'), (10, 'ties'), (12, 'zeros'), (13, 'ties'),
          (14, 'ties'), (20, 'normal'), (20, 'ties'), (25, 'zeros'), (40, 'shift'), (50, 'normal'), (51, 'normal'), (80, 'ties')]
for n, kind in wplans:
    a = [float(x) for x in wrng.normal(10, 2, n)]
    if kind == 'normal':
        b = [float(x + y) for x, y in zip(a, wrng.normal(0.3, 1, n))]
    elif kind == 'shift':
        b = [float(x + y) for x, y in zip(a, wrng.normal(-1, 1, n))]
    elif kind == 'ties':
        a = [float(x) for x in np.round(a)]
        b = [float(x) for x in np.round(np.array(a) + wrng.normal(0.5, 1.5, n))]
    else:  # zeros: some pairs unchanged
        b = [float(x + y) if k % 4 else x for k, (x, y) in enumerate(zip(a, wrng.normal(0.4, 1, n)))]
    for alt in ('two-sided', 'less', 'greater'):
        rp, p_ref, method = wilcoxon_ref(a, b, alt)
        res = stats.wilcoxon(a, b, alternative=alt)
        assert close(float(p_ref), float(res.pvalue), rel=1e-9), (n, kind, alt, float(p_ref), res.pvalue, method)
        if alt != 'two-sided':
            assert rp == float(res.statistic)
        wilcoxon.append({'a': a, 'b': b, 'alternative': alt, 'Rplus': rp, 'p': float(p_ref), 'method': method})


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

print(json.dumps({'cases': cases, 'adjust': adjust, 'hand': hand, 'treatment': treatment, 'wilcoxon': wilcoxon}))
