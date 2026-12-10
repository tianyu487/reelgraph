"""Synthetic data for the replicas (not measurements). Each block says what it imitates.

The replicas redraw published figures to test ReelGraph; their data are invented here with fixed
seeds so that the shapes resemble the originals. No value is read off the published figures.

Run from examples/replicas: python3 -I data/make.py
"""
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).parent
NOTE = '合成示例数据（不是测量值），由 data/make.py 以固定随机种子生成'


def write(name, header, rows, note=NOTE, fmt=None):
    lines = [f'# {note}', ','.join(header)]
    for r in rows:
        lines.append(','.join(x if isinstance(x, str) else (fmt or '{:.6g}').format(x) for x in r))
    (HERE / name).write_text('\n'.join(lines) + '\n')


# ---- r01: regression discontinuity in vaccine uptake (imitates Nature 2025, herpes zoster vaccination
# and dementia, Fig. 1): share of people with an outcome by week of birth relative to the eligibility
# cutoff, one point per 8-week bin; inside ±104 weeks the points used for the fit, outside drawn open.
rng = np.random.default_rng(101)
weeks = np.arange(-156, 157, 8)  # -156 … 156: never 0, so the step w/|w| is defined
panels = {
    #      level, slope/week (left), jump, slope change, noise
    'a': (0.6, 0.004, 46.5, -0.035, 1.2),
    'b': (13.2, -0.001, -0.2, -0.004, 0.45),
    'c': (4.9, -0.016, -0.25, 0.0, 0.25),
    'd': (71.0, 0.002, 0.2, -0.004, 0.7),
    'e': (73.8, 0.001, -0.3, 0.0, 0.5),
    'f': (44.0, 0.015, -0.4, -0.01, 0.8),
}
for key, (lvl, slope, jump, dslope, noise) in panels.items():
    y = lvl + slope * weeks + (weeks > 0) * (jump + dslope * weeks) + rng.normal(0, noise, len(weeks))
    if key == 'a':
        y[weeks < 0] = np.clip(y[weeks < 0], 0.05, None)
    write(f'r01_{key}.csv', ['week', 'pct'], [(int(w), float(v)) for w, v in zip(weeks, y)], fmt='{:.3f}')


# ---- r02: perovskite solar cells (imitates Nature 2025, triple-junction solar cells, Fig. 2): Voc × FF
# of three device groups (box plots with every device), and stand-ins for SEM images (cross-sections and
# top views): textures made of noise, NOT micrographs, so that the image panels have pixels to show.
from PIL import Image  # noqa: E402

rng = np.random.default_rng(202)
rows02 = []
for name, mu, sd, n in (('control', 1.05, 0.025, 12), ('hba', 1.065, 0.045, 25), ('bmp', 1.13, 0.04, 15)):
    v = rng.normal(mu, sd, n)
    pos = {'control': 1, 'hba': 2, 'bmp': 3}[name] + rng.uniform(-0.18, 0.18, n)
    rows02 += [(name, f'{name}{i + 1}', float(a), float(b)) for i, (a, b) in enumerate(zip(v, pos))]
write('r02_devices.csv', ['group', 'device', 'vff', 'pos'], rows02, fmt='{:.4f}')


def smooth(a, k):
    f = np.fft.rfft2(a)
    ky = np.fft.fftfreq(a.shape[0])[:, None]
    kx = np.fft.rfftfreq(a.shape[1])[None, :]
    return np.fft.irfft2(f * np.exp(-(kx ** 2 + ky ** 2) * k), a.shape)


(HERE.parent / 'images').mkdir(exist_ok=True)
H, W = 600, 900
for name, seed in (('r02_cross_one', 1), ('r02_cross_three', 2)):
    r = np.random.default_rng(seed)
    img = np.zeros((H, W))
    img[:90] = 0.05  # air above the film
    film = 0.45 + 0.15 * smooth(r.normal(0, 1, (H, W)), 4000)
    img[90:420] = film[90:420]
    img[95:110] = 0.9  # bright top contact
    img[420:440] = 0.95  # interface
    cols = 0.55 + 0.25 * np.sin(np.arange(W) / 3.0 + r.normal(0, 0.3, W))[None, :]
    img[440:520] = cols
    img[520:] = 0.35 + 0.05 * r.normal(0, 1, (H - 520, W))
    img += 0.05 * r.normal(0, 1, (H, W))
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(HERE.parent / 'images' / f'{name}.png')
for name, seed, scale in (('r02_top_wide', 3, 1.0), ('r02_top_zoom', 4, 4.0)):
    r = np.random.default_rng(seed)
    pts = r.uniform(0, 1, (int(140 / scale ** 2) + 6, 2)) * [W, H]
    yy, xx = np.mgrid[0:H, 0:W]
    d1 = np.full((H, W), np.inf)
    d2 = np.full((H, W), np.inf)
    for px, py in pts:
        d = np.hypot(xx - px, yy - py)
        d2 = np.minimum(d2, np.maximum(d1, d))
        d1 = np.minimum(d1, d)
    edge = np.clip((d2 - d1) / (6 * scale), 0, 1)  # dark gaps between grains
    img = (0.2 + 0.6 * edge) * (0.85 + 0.15 * smooth(r.normal(0, 1, (H, W)), 200))
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(HERE.parent / 'images' / f'{name}.png')


# ---- r03: Lyman/Balmer spectroscopy line shapes (imitates Nature 2025, sub-ppt test of the Standard Model
# with atomic hydrogen, Fig. 3c,d): fluorescence signal vs laser detuning for three velocity groups (a
# doublet of Voigt-like lines, with Poisson errors), and transition frequencies at three beam angles.
rng = np.random.default_rng(303)
det = np.arange(-30, 31, 2.0)


def doublet(x, a, w, s):
    return a * (np.exp(-((x - s) / w) ** 2) + np.exp(-((x + s) / w) ** 2)) + 0.15


for name, amp, w, s in (('t2', 4.3, 5.2, 6.2), ('t13', 2.9, 4.2, 4.6), ('t16', 1.0 * 3, 3.6, 2.9)):
    y = doublet(det, amp, w, s)
    err = 0.03 + 0.05 * np.sqrt(y)
    ys = y + rng.normal(0, 1, len(det)) * err
    write(f'r03_c_{name}.csv', ['detuning', 'signal', 'err'], [(float(a), float(b), float(c)) for a, b, c in zip(det, ys, err)], fmt='{:.4f}')
write('r03_d_exp.csv', ['angle', 'shift', 'err'], [(-0.35, -2.1, 0.9), (7.15, 0.0, 3.1), (11.65, 2.3, 1.7)], fmt='{:.3f}')
write('r03_d_sim.csv', ['angle', 'shift', 'err'], [(0.35, -1.7, 0.5), (7.85, 0.4, 0.9), (12.35, 2.7, 0.6)], fmt='{:.3f}')


# ---- r04: spectra and Balmer break strengths (imitates Nature 2025, a gas-enshrouded black hole at cosmic
# dawn, Fig. 2): three normalized spectra with their uncertainties, and break strengths of galaxy samples.
rng = np.random.default_rng(404)
lam = np.round(np.arange(0.2, 0.551, 0.0025), 4)


def spectrum(jump, slope, line_at, line_h, noise):
    base = 1 + np.clip((lam - 0.365) / 0.05, 0, 1) * jump + np.clip(lam - 0.4, 0, None) * slope
    base += line_h * np.exp(-((lam - line_at) / 0.003) ** 2)
    err = noise * (0.4 + base / 10)
    return base + rng.normal(0, 1, len(lam)) * err, err


src_f, src_e = spectrum(5, 80, 0.486, 6, 0.6)
lrd_f, lrd_e = spectrum(2.5, 35, 0.486, 3, 0.25)
qg_f, qg_e = spectrum(0.8, 7, 0.486, 0, 0.2)
write('r04_spectra.csv', ['lam', 'src', 'src_lo', 'src_hi', 'lrd', 'qg'],
      [(float(l), float(a), float(a - ae), float(a + ae), float(b), float(c)) for l, a, ae, b, c in zip(lam, src_f, src_e, lrd_f, qg_f)], fmt='{:.4f}')
write('r04_lrd.csv', ['z', 'b', 'e'], [(4.1, 2.8, 0.15), (4.5, 3.8, 0.08), (6.7, 2.9, 0.1), (6.95, 2.35, 0.12), (7.05, 3.45, 0.25), (8.3, 1.4, 0.12)], fmt='{:.3f}')
write('r04_qg.csv', ['z', 'b', 'e'], [(4.9, 2.65, 0.08), (5.2, 1.5, 0.06), (7.25, 2.55, 0.18), (7.3, 1.5, 0.06)], fmt='{:.3f}')
write('r04_typical.csv', ['z', 'b'], [(5.5, 1.02), (6.5, 0.92), (7.5, 0.86), (8.55, 0.8)], fmt='{:.3f}')
write('r04_this.csv', ['z', 'b', 'e'], [(7.76, 7.7, 2.3)], fmt='{:.3f}')


# ---- r05: stacked palaeoclimate records on one age axis (imitates Nature 2025, recurrent humid phases in
# Arabia over 8 Myr, Fig. 1): a benthic δ18O stack, C4 plant fractions at sites (three bins by value), and
# U–Th / U–Pb ages with 2σ errors, and their frequency.
rng = np.random.default_rng(505)
age = np.arange(0, 8001, 5.0)
amp = 0.15 + 0.55 * np.clip((3000 - age) / 3000, 0, 1)
d18 = 4.5 - 0.00018 * age - 0.25 * (age < 2700) * (1 - age / 2700) + amp * np.sin(2 * np.pi * age / 41) + 0.35 * amp * np.sin(2 * np.pi * age / 100) + rng.normal(0, 0.06, len(age))
d18 = np.clip(d18, 2.65, 5.35)
write('r05_d18o.csv', ['age', 'd18o'], [(float(a), float(b)) for a, b in zip(age, d18)], fmt='{:.4f}')
sites = rng.uniform(100, 7300, 38)
c4 = np.clip(60 - sites / 140 + rng.normal(0, 7, len(sites)), 18, 68)
write('r05_c4.csv', ['age', 'c4'], [(float(a), float(b)) for a, b in zip(sites, c4)], fmt='{:.2f}')
ages = np.concatenate([rng.uniform(80, 400, 8), rng.uniform(600, 2300, 10), rng.uniform(2500, 4200, 16), rng.uniform(5900, 7500, 7)])
errs = np.clip(ages * rng.uniform(0.02, 0.12, len(ages)), 15, 700)
rows = 1 + (np.arange(len(ages)) % 9) * 1.0
write('r05_ages.csv', ['age', 'row', 'err'], [(float(a), float(r), float(e)) for a, r, e in zip(ages, rows, errs)], fmt='{:.2f}')
bins = np.arange(0, 8001, 200.0)
hist, _ = np.histogram(ages[ages > 500], bins)
freq = hist / hist.sum() / 200 * 1.0
write('r05_freq.csv', ['age', 'f'], [(float(b + 100), float(v)) for b, v in zip(bins[:-1], freq)], fmt='{:.6g}')
# the U–Th ages (younger than 500 ka) on their own scale, in 50 ka bins: the twin axis of panel g
bins_th = np.arange(0, 501, 50.0)
hist_th, _ = np.histogram(ages[ages <= 500], bins_th)
freq_th = hist_th / hist_th.sum() / 50
write('r05_freq_uth.csv', ['age', 'f'], [(float(b + 25), float(v)) for b, v in zip(bins_th[:-1], freq_th)], fmt='{:.6g}')


# ---- r06: thermal exposure along elevation transects (imitates Nature 2025, limited thermal tolerance in
# tropical insects, Fig. 3a,b): hourly temperatures at sites by elevation; points above the critical range
# are coloured by the time to heat coma (four classes), the rest grey.
rng = np.random.default_rng(606)
for region, top, lapse in (('peru', 47, 0.0072), ('kenya', 55, 0.0055)):
    rows = {'bg': [], 'c480': [], 'c60': [], 'c10': [], 'c1': []}
    for elev in np.arange(200, 4000, 60.0):
        tmax = top - lapse * elev + rng.normal(0, 2.5)
        temps = np.linspace(max(1, tmax - 38 + lapse * elev * 2), tmax, 14) + rng.normal(0, 0.3, 14)
        for t in temps:
            margin = t - 36
            key = 'bg' if margin < -6 else 'c480' if margin < 0 else 'c60' if margin < 3 else 'c10' if margin < 6.5 else 'c1'
            rows[key].append((float(elev), float(t)))
    write(f'r06_{region}.csv', ['elev', 'temp', 'coma'], [(e, t, key) for key, rr in rows.items() for e, t in rr], fmt='{:.2f}')


# ---- r07: zebrafish spinal cord, myelin swellings (imitates Science 2025, myelin sheaths withstand
# damage and remodel, Fig. 2A–D): stand-in two-channel images (bright horizontal sheaths, magenta cell
# bodies; noise, NOT micrographs) and swelling counts per 100 µm for control and OMR fish.
rng = np.random.default_rng(707)
H, W = 300, 1000


def sheaths(r, n, blobs):
    img = np.zeros((H, W))
    yy, xx = np.mgrid[0:H, 0:W]
    for _ in range(n):
        y0 = r.uniform(10, H - 10)
        tilt = r.normal(0, 0.02)
        x0, x1 = sorted(r.uniform(0, W, 2))
        width = r.uniform(1.5, 4)
        line = np.exp(-((yy - (y0 + tilt * (xx - x0))) / width) ** 2) * ((xx > x0) & (xx < x1))
        img += r.uniform(0.3, 1) * line
    for _ in range(blobs):
        cx, cy, rad = r.uniform(0, W), r.uniform(0, H), r.uniform(8, 16)
        img += 0.9 * np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / rad ** 2) ** 2)
    return np.clip(img + 0.04 * r.normal(0, 1, (H, W)), 0, 1.5) / 1.5


for name, seed, blobs in (('r07_ctrl', 11, 2), ('r07_omr', 12, 14)):
    r = np.random.default_rng(seed)
    white = sheaths(r, 90, blobs)
    magenta = np.zeros((H, W))
    yy, xx = np.mgrid[0:H, 0:W]
    for _ in range(4 if 'omr' in name else 1):
        cx, cy = r.uniform(0, W), r.uniform(30, H - 30)
        magenta += np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / 22 ** 2))
    magenta = np.clip(magenta + 0.05 * r.normal(0, 1, (H, W)), 0, 1)
    Image.fromarray((white * 65535).astype(np.uint16)).save(HERE.parent / 'images' / f'{name}_sheath.png')
    Image.fromarray((magenta * 65535).astype(np.uint16)).save(HERE.parent / 'images' / f'{name}_cells.png')
rows = []
for grp, mu, sd, n in (('control', 2.5, 1.4, 16), ('OMR', 6.8, 3.0, 18)):
    for i, v in enumerate(np.clip(rng.normal(mu, sd, n), 0, None)):
        rows.append((grp, f'{grp}{i + 1}', float(v), (1 if grp == 'control' else 2) + rng.uniform(-0.18, 0.18)))
write('r07_dorsal.csv', ['group', 'fish', 'swellings', 'pos'], rows, fmt='{:.3f}')
rows = []
for grp, mu, sd, n in (('control', 1.2, 1.0, 16), ('OMR', 4.4, 2.8, 18)):
    for i, v in enumerate(np.clip(rng.normal(mu, sd, n), 0, None)):
        rows.append((grp, f'{grp}{i + 1}', float(v), (1 if grp == 'control' else 2) + rng.uniform(-0.18, 0.18)))
write('r07_ventral.csv', ['group', 'fish', 'swellings', 'pos'], rows, fmt='{:.3f}')


# ---- r08: training curves (imitates Nature 2025, DeepSeek-R1, Fig. 1): accuracy during RL training
# (two metrics, every 200 steps) and the average response length with its spread.
rng = np.random.default_rng(808)
steps = np.arange(200, 10001, 200.0)
p1 = 0.16 + 0.62 * (1 - np.exp(-steps / 5200)) + rng.normal(0, 0.02, len(steps))
cons = np.clip(0.25 + 0.65 * (1 - np.exp(-steps / 2400)) + rng.normal(0, 0.035, len(steps)), 0, 0.867)
write('r08_acc.csv', ['step', 'pass1', 'cons16'], [(float(s), float(a), float(b)) for s, a, b in zip(steps, p1, cons)], fmt='{:.4f}')
st = np.arange(0, 10401, 25.0)
mean = 500 + 13000 * (st / 10400) ** 2.2 + rng.normal(0, 250, len(st)) * (1 + st / 5000)
spread = 300 + 2200 * (st / 10400) ** 1.5
mean = np.clip(mean, 450, None)
spread = np.minimum(spread, mean - 100)
write('r08_len.csv', ['step', 'len', 'lo', 'hi'], [(float(s), float(m), float(m - d * rng.uniform(0.6, 1.4)), float(m + d * rng.uniform(0.6, 1.4))) for s, m, d in zip(st, mean, spread)], fmt='{:.1f}')


# ---- r09: maths z scores by school category and gender over three test waves, and rank histograms
# (imitates Nature 2025, rapid emergence of a maths gender gap in first grade, Fig. 1b,c).
rng = np.random.default_rng(909)
cats = [('Private', ['Higher', 'Lower']), ('Regular public', ['Highest', 'Higher', 'Lower', 'Lowest']), ('PE', ['Higher', 'Lower']), ('HPE', ['Higher', 'Lower'])]
base = [0.28, 0.15, 0.23, 0.15, 0.05, -0.12, -0.22, -0.44, -0.41, -0.62]
x = []
k = 0
for gi, (g, levels) in enumerate(cats):
    for li, _ in enumerate(levels):
        x.append(1 + k)  # category positions 1…10 (the brackets under the axis show the school types)
        k += 1
for wave, gap in (('t1', 0.0), ('t2', 0.08), ('t3', 0.24)):
    boys = np.array(base) + gap / 2 + rng.normal(0, 0.012, len(base)) + (0.1 if wave == 't3' else 0)
    girls = np.array(base) - gap / 2 + rng.normal(0, 0.012, len(base)) + (0.02 if wave == 't3' else 0)
    school = [g for g, levels in cats for _ in levels]
    long = [(float(p), float(v), sex, f'{sex} {sc}') for p, b, c, sc in zip(x, boys, girls, school) for v, sex in ((b, 'Boys'), (c, 'Girls'))]
    write(f'r09_{wave}.csv', ['pos', 'z', 'sex', 'series'], long, fmt='{:.4f}')
    pct = np.arange(2, 100, 4.0)
    tilt = {'t1': 0, 't2': 0.6, 't3': 2.5}[wave]
    b_counts = 11500 + tilt * 1500 * ((pct - 50) / 50) ** 3 * 2 + rng.normal(0, 400, len(pct))
    g_counts = 11500 - tilt * 1500 * ((pct - 50) / 50) ** 3 * 2 + rng.normal(0, 400, len(pct))
    write(f'r09_{wave}_hist.csv', ['pct', 'boys', 'girls'], [(float(p), float(b), float(c)) for p, b, c in zip(pct, b_counts, g_counts)], fmt='{:.0f}')


# ---- r10: aqueous iodine battery cycling (imitates Nature 2025, non-halogen aqueous electrolytes for
# four-electron iodine conversion, Fig. 3c): specific capacity and Coulombic efficiency over 400 cycles
# for three electrolytes.
rng = np.random.default_rng(1010)
cyc = np.arange(1, 401, 1.0)
cap = {
    'ch3coo': 455 - 30 * (1 - np.exp(-cyc / 40)) + rng.normal(0, 1.5, len(cyc)),
    'cf3so3': 330 - 40 * (cyc / 400) ** 1.3 + rng.normal(0, 1.2, len(cyc)),
    'cf3coo': 225 + 175 * np.exp(-cyc / 45) + rng.normal(0, 1.2, len(cyc)),
}
ce = {k: np.clip(96 - 10 * np.exp(-cyc / v) + rng.normal(0, 0.3, len(cyc)), 84.5, 99) for k, v in (('ch3coo', 12), ('cf3so3', 6), ('cf3coo', 9))}
write('r10_cycling.csv', ['cycle', 'cap_ch3coo', 'cap_cf3so3', 'cap_cf3coo', 'ce_ch3coo', 'ce_cf3so3', 'ce_cf3coo'],
      [(float(c), *(float(cap[k][i]) for k in ('ch3coo', 'cf3so3', 'cf3coo')), *(float(ce[k][i]) for k in ('ch3coo', 'cf3so3', 'cf3coo'))) for i, c in enumerate(cyc)], fmt='{:.3f}')
