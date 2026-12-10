"""Synthetic data for the round-2 replicas r11–r20 (not measurements). Each block says what it imitates.

As in make.py, every value is invented here with fixed seeds so that the shapes resemble the originals;
no value is read off the published figures, and the images are noise textures, not micrographs or photos.

Run from examples/replicas: python3 -I data/make2.py
"""
import pathlib

import numpy as np
from PIL import Image

HERE = pathlib.Path(__file__).parent
IMG = HERE.parent / 'images'
IMG.mkdir(exist_ok=True)
NOTE = '合成示例数据（不是测量值），由 data/make2.py 以固定随机种子生成'


def write(name, header, rows, fmt='{:.6g}'):
    lines = [f'# {NOTE}', ','.join(header)]
    for r in rows:
        lines.append(','.join(x if isinstance(x, str) else fmt.format(x) for x in r))
    (HERE / name).write_text('\n'.join(lines) + '\n')


def smooth(a, k):
    f = np.fft.rfft2(a)
    ky = np.fft.fftfreq(a.shape[0])[:, None]
    kx = np.fft.rfftfreq(a.shape[1])[None, :]
    return np.fft.irfft2(f * np.exp(-(kx ** 2 + ky ** 2) * k), a.shape)


def save16(name, a):
    Image.fromarray((np.clip(a, 0, 1) * 65535).astype(np.uint16)).save(IMG / f'{name}.png')


def save8(name, a):
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(IMG / f'{name}.png')


def blobs(r, h, w, n, rad, amp=1.0):
    yy, xx = np.mgrid[0:h, 0:w]
    img = np.zeros((h, w))
    for _ in range(n):
        cx, cy, rr = r.uniform(0, w), r.uniform(0, h), rad * r.uniform(0.7, 1.3)
        img += amp * r.uniform(0.5, 1) * np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / rr ** 2) ** 2)
    return img


# ---- r11: distributed acoustic sensing in a fjord (imitates Nature 2025, calving-driven fjord dynamics
# resolved by seafloor fibre sensing, Fig. 3): normalized seismograms at three stations, and strain-rate
# "waterfall" grids (time × distance along the cable) with wave arrivals along a hyperbola or a V.
rng = np.random.default_rng(1101)


def waterfall(name, t, d, arrivals, seed, noise=0.12):
    r = np.random.default_rng(seed)
    T, D = np.meshgrid(t, d)
    z = noise * smooth(r.normal(0, 1, T.shape), 2) * 3
    z += 0.12 * r.normal(0, 1, (len(d), 1)) * np.ones_like(T)  # horizontal stripes (channel noise)
    for fn, amp, f0 in arrivals:
        ta = fn(d)[:, None]
        w = (t[-1] - t[0]) / 30
        z += amp * np.exp(-((T - ta) / w) ** 2) * np.sin(2 * np.pi * f0 * (T - ta) * 0.06 / w)
    z = np.clip(z, -0.999, 0.999)
    write(name, ['t', 'dist', 'z'], [(float(a), float(b), float(c)) for a, b, c in zip(T.ravel(), D.ravel(), z.ravel())], fmt='{:.5g}')


ta = np.round(np.linspace(0.012, 1.988, 100), 4)
da = np.round(np.linspace(725, 4975, 86), 2)
# direct acoustic wave from a source near 3,700 m, 120 m off the cable, at 800 m/s, leaving at 0.12 s
waterfall('r11_a_das.csv', ta, da, [(lambda d: 0.12 + np.hypot(d - 3700, 120) / 800, 1.0, 9), (lambda d: 0.45 + np.abs(d - 3700) / 1450, 0.5, 6)], 1102)
# b: a source near the shore end (250 m off the cable at 1,900 m), and its three seismograms
tb = np.round(np.linspace(0.0145, 2.8855, 100), 4)
waterfall('r11_b_das.csv', tb, da, [(lambda d: 0.05 + np.hypot(d - 1900, 250) / 800, 1.0, 9), (lambda d: 0.35 + np.abs(d - 1900) / 500, 0.5, 5)], 1105)
for panel, tmax, delays in (('a', 2.0, (0.6, 0.75, 0.9)), ('b', 2.9, (0.5, 0.65, 0.8))):
    rows = []
    for k, (sta, delay, off) in enumerate(zip(('QJT01', 'QJT02', 'QJT03'), delays, (2.0, 1.0, 0.0))):
        tt = np.arange(0, tmax + 0.0001, 0.005)
        v = 0.04 * rng.normal(0, 1, len(tt)) + np.exp(-((tt - delay) / 0.08) ** 2) * np.sin(2 * np.pi * 11 * (tt - delay))
        v = v / np.max(np.abs(v)) * 0.45
        rows += [(float(a), sta, float(b), float(b + off)) for a, b in zip(tt, v)]
    write(f'r11_{panel}_traces.csv', ['t', 'sta', 'v', 'voff'], rows, fmt='{:.5g}')

tc = np.round(np.linspace(3, 597, 100), 2)
dc = np.round(np.linspace(50, 7350, 74), 1)
r = np.random.default_rng(1103)
events = np.sort(r.uniform(20, 580, 26))
grid = []
T, D = np.meshgrid(tc, dc)
z = 0.12 * smooth(r.normal(0, 1, T.shape), 1) * 3
for e in events:
    z += r.uniform(0.3, 0.8) * np.exp(-((T - e) / 4) ** 2) * (0.6 + 0.4 * np.sin(D / 200 + e))
z = np.clip(z, -0.999, 0.999)
write('r11_c_das.csv', ['t', 'dist', 'z'], [(float(a), float(b), float(c)) for a, b, c in zip(T.ravel(), D.ravel(), z.ravel())], fmt='{:.5g}')
tt = np.arange(0, 600.001, 0.5)
vel = 0.6 * r.normal(0, 1, len(tt))
for e in events:
    vel += r.uniform(2, 9) * np.exp(-((tt - e) / 2.5) ** 2) * np.sin(2 * np.pi * 0.8 * (tt - e))
write('r11_c_trace.csv', ['t', 'vel'], [(float(a), float(b)) for a, b in zip(tt, np.clip(vel, -14.5, 14.5))], fmt='{:.4g}')
write('r11_c_triggers.csv', ['t', 'y'], [(float(e), -11.0) for e in events], fmt='{:.4g}')

td = np.round(np.linspace(-1.85, 21.85, 100), 3)
dd = np.round(np.linspace(60, 7240, 76), 1)
# Scholte wave from 3,800 m at 231 m/s (V shape), and a faster arrival at 800 m/s
waterfall('r11_d_das.csv', td, dd, [(lambda d: 4.0 + np.abs(d - 3800) / 231, 0.9, 1.2), (lambda d: 2.0 + np.abs(d - 3800) / 800, 0.5, 2.5)], 1104)
tt = np.arange(-2, 22.001, 0.02)
vel = 0.6 * r.normal(0, 1, len(tt)) + 11 * np.exp(-((tt - 6.5) / 1.8) ** 2) * np.sin(2 * np.pi * 1.1 * (tt - 6.5))
write('r11_d_trace.csv', ['t', 'vel'], [(float(a), float(b)) for a, b in zip(tt, np.clip(vel, -14.5, 14.5))], fmt='{:.4g}')


# ---- r12: neutrophil extracellular traps (imitates Science 2026, RAD51 stabilizes NETs, Fig. 2): stand-in
# three-channel images (nuclei, RAD51, NE; noise, NOT micrographs), RAD51 per cell for four conditions,
# a stand-in western blot, NET fluorescence over time with a logistic fit per condition, and final NET
# fluorescence per well for five conditions.
rng = np.random.default_rng(1201)
S = 200
for k, (cond, rad, ne, nuc) in enumerate((('naive', 0.05, 0.4, 60), ('pma', 0.25, 0.45, 55), ('iono', 0.6, 0.6, 50), ('hyphae', 0.9, 0.3, 30))):
    r = np.random.default_rng(1210 + k)
    save16(f'r12_{cond}_dapi', blobs(r, S, S, nuc, 4) + 0.03 * r.normal(0, 1, (S, S)))
    save16(f'r12_{cond}_rad51', rad * (0.5 + smooth(r.normal(0, 1, (S, S)), 30) * 8) * blobs(r, S, S, nuc, 6) + 0.03 * r.normal(0, 1, (S, S)))
    save16(f'r12_{cond}_ne', ne * np.clip(0.4 + smooth(r.normal(0, 1, (S, S)), 60) * 10, 0, 1))
rows = []
for g, mu, sd, n in (('Naive', 12, 5, 60), ('PMA', 15, 3, 60), ('Ionomycin', 58, 12, 120), ('Hyphae', 90, 22, 90)):
    v = np.clip(rng.normal(mu, sd, n), 2, 190)
    pos = {'Naive': 1, 'PMA': 2, 'Ionomycin': 3, 'Hyphae': 4}[g] + rng.uniform(-0.2, 0.2, n)
    rows += [(g, float(a), float(b)) for a, b in zip(v, pos)]
write('r12_rad51.csv', ['group', 'rad51', 'pos'], rows, fmt='{:.4g}')
# a stand-in blot: 4 lanes, dark bands on a light background (stored as 8-bit, 0 = white after inversion)
H, W = 120, 200
img = np.zeros((H, W))
yy, xx = np.mgrid[0:H, 0:W]
lanes = [25 + 50 * i for i in range(4)]
for i, x0 in enumerate(lanes):
    for y0, a in ((40, (0.45, 0.4, 0.95, 0.8)[i]), (95, 0.6)):
        img += a * np.exp(-((xx - x0) / 16) ** 8) * np.exp(-((yy - y0) / 4) ** 2)
    if i >= 2:
        img += (0.15, 0.45)[i - 2] * np.exp(-((xx - x0) / 16) ** 8) * np.exp(-((yy - 22) / 3) ** 2)
img += 0.03 * rng.normal(0, 1, (H, W)) + 0.05
save8('r12_blot', 1 - np.clip(img, 0, 1))
rows = []
tt = np.arange(0, 19.01, 0.5)
for g, t0, k, decay in (('PMA', 1.6, 1.6, 0.05), ('Hyphae', 3.8, 0.75, 0.004), ('RI1', 3.8, 0.8, 0.022)):
    for rep in range(3):
        y = (1 / (1 + np.exp(-k * (tt - t0)))) * np.exp(-decay * np.clip(tt - t0 - 2, 0, None)) + rng.normal(0, 0.03, len(tt))
        rows += [(g, f'{g}{rep + 1}', float(a), float(b)) for a, b in zip(tt, y)]
write('r12_course.csv', ['group', 'rep', 't', 'f'], rows, fmt='{:.4g}')
rows = []
for g, mu, sd, n in (('PMA', 0.40, 0.07, 5), ('Hyphae', 0.91, 0.05, 8), ('Ionomycin', 0.89, 0.03, 4), ('HyphaeRI', 0.66, 0.06, 6), ('IonoRI', 0.43, 0.08, 6)):
    v = np.clip(rng.normal(mu, sd, n), 0.05, 0.99)
    pos = {'PMA': 1, 'Hyphae': 2, 'Ionomycin': 3, 'HyphaeRI': 4, 'IonoRI': 5}[g] + rng.uniform(-0.15, 0.15, n)
    rows += [(g, float(a), float(b)) for a, b in zip(v, pos)]
write('r12_final.csv', ['group', 'f', 'pos'], rows, fmt='{:.4g}')
# bar heights: the mean and SD (n − 1) of each group, from the rows as written (ReelGraph's bars cannot summarise)
vals = {}
for g, f, _ in rows:
    vals.setdefault(g, []).append(float('{:.4g}'.format(f)))
write('r12_final_mean.csv', ['group', 'pos', 'mean', 'sd'], [(g, float(i + 1), float(np.mean(v)), float(np.std(v, ddof=1))) for i, (g, v) in enumerate(vals.items())], fmt='{:.6g}')


# ---- r13: silencing mitochondrial translation (imitates Science 2025, silencing mitochondrial gene
# expression in living cells, Fig. 1): a stand-in [35S]Met autoradiogram (bands per lane, NOT a gel),
# dose–response of protein synthesis per chimera (three replicates, Hill curves) and a log2 fold-change grid.
rng = np.random.default_rng(1301)
H, W = 260, 420
img = np.full((H, W), 0.04)
yy, xx = np.mgrid[0:H, 0:W]
bands = [('ND5', 22), ('COX1', 48), ('CYTB', 62), ('ND2', 76), ('ND1', 86), ('COX2', 104), ('ATP6', 120), ('ND3', 168), ('ND4L', 196), ('ATP8', 222)]
for lane in range(14):
    x0 = 15 + 30 * lane
    conc = [0, 2, 1, 0.5, 0.25, 0.125, 0.063, 0, 0.5, 0.25, 0.125, 0.063, 0.031, 0.016][lane]
    for name, y0 in bands:
        a = 0.75 * rng.uniform(0.85, 1.1)
        if name == 'COX1':
            a *= 1 / (1 + (conc / (0.4 if lane < 7 else 0.06)) ** 1.2)
        img += a * np.exp(-((xx - x0) / 11) ** 8) * np.exp(-((yy - y0) / 2.6) ** 2)
img += 0.04 * smooth(rng.normal(0, 1, (H, W)), 3) * 4
save8('r13_gel', 1 - np.clip(img, 0, 1))
rows = []
for panel, chim, ctrl, ic50, hill, doses in (
    ('b', 'COX1', 'ND2', 0.48, 1.1, [0, 0.0625, 0.125, 0.25, 0.5, 1, 2]),
    ('c', 'COX1', 'ND2', 0.10, 1.3, [0, 0.0156, 0.031, 0.0625, 0.125, 0.25, 0.5]),
    ('e', 'ATP8', 'COX2', 0.10, 1.6, [0, 0.008, 0.016, 0.031, 0.0625, 0.125, 0.25, 0.5]),
    ('f', 'CYTB', 'ND2', 0.03, 1.4, [0, 0.008, 0.016, 0.031, 0.0625, 0.125, 0.25, 0.5]),
    ('g', 'ND2', 'CYTB', 0.025, 1.2, [0, 0.008, 0.016, 0.031, 0.0625, 0.125, 0.25]),
):
    for d in doses:
        for rep in range(3):
            y = max(100 / (1 + (d / ic50) ** hill) + rng.normal(0, 4), 0.5)
            rows.append((panel, chim, f'{panel}{chim}', float(d), float(y)))
            rows.append((panel, ctrl, f'{panel}{ctrl}', float(d), float(100 + rng.normal(0, 5) + (2 if d > 0 else 0))))
write('r13_dose.csv', ['panel', 'protein', 'series', 'dose', 'synth'], rows, fmt='{:.4g}')
genes = ['ATP6', 'ATP8', 'COX1', 'COX2', 'COX3', 'CYTB', 'ND1', 'ND2', 'ND3', 'ND4', 'ND4L', 'ND5', 'ND6', 'RNR1', 'RNR2']
rows = []
for j, g in enumerate(genes):
    for i in range(5):
        v = rng.normal(0, 0.12)
        if g == 'COX1' and i < 2:
            v = -1.6 + rng.normal(0, 0.15)
        rows.append((float(i + 1), float(len(genes) - j), float(v)))
write('r13_ip.csv', ['chim', 'gene', 'lfc'], rows, fmt='{:.4g}')


# ---- r14: early lung carcinogenesis (imitates Science 2025, aberrant basal cell clonal dynamics shape
# early lung carcinogenesis, Fig. 3): a UMAP-like embedding (clusters as Gaussian blobs; NOT a real
# embedding), effect sizes per cell type, a pseudotime trajectory, stand-in two-channel whole mounts and
# the KRT13+ / SCGB1A1+ surface per animal.
rng = np.random.default_rng(1401)
types = [('basalprol', 6.5, 8.5), ('basal', 3.0, 5.5), ('tgm2', 4.2, 7.8), ('mecom', 5.5, 5.0), ('krt14', 6.0, 6.8), ('krt4', 7.8, 6.0),
         ('secretory', 8.5, 4.0), ('secmecom', 9.2, 2.5), ('deut', 2.0, -1.5), ('ciliated', 1.5, -3.2), ('neuro', -3.5, 5.0), ('iono', 6.0, -4.0), ('tuft', 3.0, 0.5)]
rows = []
for name, cx, cy in types:
    n = 260 if name not in ('neuro', 'iono', 'tuft') else 40
    xy = rng.normal(0, 0.75, (n, 2)) + [cx, cy]
    for (x, y) in xy:
        cond = 'NTCU' if rng.uniform() < (0.75 if name in ('krt4', 'krt14') else 0.3 if name == 'basal' else 0.5) else 'Control'
        rows.append((name, cond, float(x), float(y)))
rng.shuffle(rows)
write('r14_umap.csv', ['u1', 'u2', 'type', 'cond'], [(r[2], r[3], r[0], r[1]) for r in rows], fmt='{:.4g}')
eff = {'basalprol': 0, 'basal': -1.0, 'tgm2': 0, 'mecom': 0, 'krt14': 0.58, 'krt4': 1.05, 'secretory': 0, 'secmecom': 0, 'deut': 0, 'ciliated': 0, 'neuro': 0, 'iono': 0, 'tuft': 0}
write('r14_effect.csv', ['pos', 'type', 'lfc'], [(float(i + 1), n, float(eff[n])) for i, (n, _, _) in enumerate(types)], fmt='{:.3g}')
rows = []
for k in range(1400):
    s = rng.uniform(0, 1)
    if s < 0.55:
        x = rng.uniform(-8, 1.5)
        y = 2.0 - 0.09 * (x + 3.5) ** 2 + rng.normal(0, 0.15)
        pt = 8 + (1.5 - x) * 1.1
    elif s < 0.85:
        x = rng.uniform(1.5, 6.5)
        y = -0.5 + 0.35 * (x - 1.5) + 0.06 * (x - 1.5) ** 2 + rng.normal(0, 0.15)
        pt = max(0, 7 - (x - 1.5) * 1.3)
    else:
        x = 1.8 + rng.normal(0, 0.2)
        y = rng.uniform(-2.3, -0.4)
        pt = 9 + (-0.4 - y) * 2
    rows.append((float(x), float(y), float(np.clip(pt + rng.normal(0, 0.4), 0, 17.9))))
write('r14_traj.csv', ['c1', 'c2', 'pt'], rows, fmt='{:.4g}')
for k, name in enumerate(('ctrl', 'ntcu')):
    r = np.random.default_rng(1410 + k)
    H, W = 360, 240
    yy, xx = np.mgrid[0:H, 0:W]
    stripes = (0.5 + 0.5 * np.sin(yy / 9 + r.normal(0, 0.3, (H, 1)))) * np.exp(-((xx - 120) / 90) ** 4)
    mag = (0.15 if k == 0 else 0.8) * stripes * np.clip(0.5 + smooth(r.normal(0, 1, (H, W)), 20) * 6, 0, 1)
    yel = (0.7 if k == 0 else 0.1) * np.clip(smooth(r.normal(0, 1, (H, W)), 40) * 8 + 0.3, 0, 1) * np.exp(-((xx - 120) / 70) ** 4)
    save16(f'r14_{name}_krt13', mag + 0.02 * r.normal(0, 1, (H, W)))
    save16(f'r14_{name}_scgb', yel + 0.02 * r.normal(0, 1, (H, W)))
rows = []
for g, mk, mu, sd in (('Ctrl', 'krt13', 2.5, 1.5), ('NTCU', 'krt13', 40, 14), ('Ctrl', 'scgb', 39, 14), ('NTCU', 'scgb', 10, 6)):
    v = np.clip(rng.normal(mu, sd, 4), 0.3, None)
    pos = {'Ctrl': 1, 'NTCU': 2}[g] + rng.uniform(-0.12, 0.12, 4)
    rows += [(g, mk, float(a), float(b)) for a, b in zip(v, pos)]
write('r14_surface.csv', ['pct', 'pos', 'group', 'marker'], [(r[2], r[3], r[0], r[1]) for r in rows], fmt='{:.4g}')
# bar heights: mean and SEM of each group as written (ReelGraph's bars cannot summarise)
vals = {}
for g, mk, v, _ in rows:
    vals.setdefault((mk, g), []).append(float('{:.4g}'.format(v)))
write('r14_surface_mean.csv', ['pos', 'mean', 'sem', 'marker', 'group'], [(float({'Ctrl': 1, 'NTCU': 2}[g]), float(np.mean(v)), float(np.std(v, ddof=1) / np.sqrt(len(v))), mk, g) for (mk, g), v in vals.items()], fmt='{:.6g}')


# ---- r15: neoadjuvant immunotherapy in colon cancer (imitates Nature 2025, Fig. 5): signature z scores per
# sample (clustered here with scipy, average linkage on correlation distance), TBRS scores by subtype, a
# score–score correlation per response group, and TGFβ counts per mm².
from scipy.cluster.hierarchy import leaves_list, linkage  # noqa: E402

rng = np.random.default_rng(1501)
sigs = ['Proliferation', 'B cells', 'Treg traffic', 'MHCI', 'MHCII', 'TAMs', 'Effector cells', 'NK cells', 'T cells', 'Checkpoint', 'EMT', 'CAFs',
        'Angiogenesis', 'Endothelium', 'Matrix', 'Neutrophils', 'Granulocytes', 'Myeloid traffic', 'M1 signature', 'Antitumour cytokines']
ns = 40
subtype = rng.choice(['Depleted', 'Fibrotic', 'Inflamed', 'InflFib'], ns, p=[0.25, 0.2, 0.2, 0.35])
immune = np.array([s in ('Inflamed', 'InflFib') for s in subtype], float)
fib = np.array([s in ('Fibrotic', 'InflFib') for s in subtype], float)
load = np.array([[0.2, -0.8] if i == 0 else [1, 0] if i < 10 else [0, 1] if i < 15 else [0.6, 0.6] for i in range(len(sigs))])
Z = load @ np.vstack([immune * 2 - 1, fib * 2 - 1]) + rng.normal(0, 0.6, (len(sigs), ns))
Z = (Z - Z.mean(1, keepdims=True)) / Z.std(1, keepdims=True)
Z = np.clip(Z, -2.9, 2.9)
row_order = leaves_list(linkage(Z, 'average', metric='correlation'))
col_order = np.argsort(subtype.astype('U'), kind='stable')
rows = []
for jj, j in enumerate(row_order):
    for ii, i in enumerate(col_order):
        rows.append((float(ii + 1), float(len(sigs) - jj), float(Z[j, i])))
write('r15_heat.csv', ['sample', 'sig', 'z'], rows, fmt='{:.4g}')
write('r15_sigorder.csv', ['pos', 'name'], [(float(len(sigs) - jj), sigs[j]) for jj, j in enumerate(row_order)], fmt='{:.3g}')
resp = rng.choice(['NR', 'R'], ns, p=[0.6, 0.4])
# annotation strips over the heat map: one row per sample in the heat map's column order
write('r15_annot.csv', ['sample', 'one', 'subtype', 'resp'], [(float(ii + 1), 1.0, str(subtype[i]), str(resp[i])) for ii, i in enumerate(col_order)], fmt='{:.3g}')
rows = []
fscore = 0.12 + 0.035 * (subtype == 'InflFib') + rng.normal(0, 0.018, ns)
tscore = 0.165 + 0.03 * (subtype == 'InflFib') + rng.normal(0, 0.02, ns)
cafs = 0.32 + 0.06 * fib + rng.normal(0, 0.035, ns)
tgf = 0.29 + 0.25 * (cafs - 0.3) + rng.normal(0, 0.009, ns)
til = -0.2 + 0.9 * (cafs - 0.3) * (resp == 'NR') + rng.normal(0, 0.05, ns)
for i in range(ns):
    grp = 'InflFib' if subtype[i] == 'InflFib' else 'Other'
    rows.append((grp, resp[i], subtype[i], float((1 if grp == 'InflFib' else 2) + rng.uniform(-0.15, 0.15)), float(fscore[i]), float(tscore[i]), float(cafs[i]), float(tgf[i]), float(til[i])))
write('r15_scores.csv', ['pos', 'ftbrs', 'ttbrs', 'cafs', 'tgf', 'til', 'grp', 'resp', 'subtype'], [(r[3], r[4], r[5], r[6], r[7], r[8], r[0], r[1], r[2]) for r in rows], fmt='{:.5g}')
rows = []
for g, mu, sd, n in (('NR', 1100, 520, 22), ('R', 950, 380, 9)):
    v = np.clip(rng.normal(mu, sd, n), 150, 2150)
    rows += [(g, float(a), float({'NR': 1, 'R': 2}[g] + rng.uniform(-0.15, 0.15))) for a in v]
write('r15_tgfb.csv', ['count', 'pos', 'resp'], [(r[1], r[2], r[0]) for r in rows], fmt='{:.4g}')


# ---- r16: generative materials design (imitates Nature 2025, a generative model for inorganic materials
# design, Fig. 3a–d): percentages of stable, unique and new structures per method and system type (mean ±
# SD over systems), and counts on the combined convex hull. Bars of one category sit side by side at
# category ± 0.27 (the x positions are written here: ReelGraph has no dodge).
rng = np.random.default_rng(1601)
methods = ['MatterGen', 'Substitution', 'RSS']
rows = []
for ci, (cat, means) in enumerate((('well', (83, 63, 60)), ('partial', (65, 42, 50)), ('not', (48, 35, 35)))):
    for mi, m in enumerate(methods):
        rows.append(('type', cat, m, float(ci + 1 + (mi - 1) * 0.27), float(means[mi] + rng.normal(0, 1)), float(rng.uniform(7, 20))))
for ci, (cat, means) in enumerate((('3', (77, 63, 63)), ('4', (65, 46, 52)), ('5', (54, 28, 28)))):
    for mi, m in enumerate(methods):
        rows.append(('elements', cat, m, float(ci + 1 + (mi - 1) * 0.27), float(means[mi] + rng.normal(0, 1)), float(rng.uniform(6, 22))))
write('r16_sun.csv', ['panel', 'cat', 'method', 'pos', 'sun', 'sd'], rows, fmt='{:.4g}')
rows = []
for panel, table in (('type', ((24, 22, 3, 12), (5, 4, 2, 1), (2, 9, 3, 0))), ('elements', ((14, 16, 3, 5), (7, 15, 4, 5), (10, 4, 1, 3)))):
    for ci, counts in enumerate(table):
        for mi, (m, c) in enumerate(zip(methods + ['AlexMP'], counts)):
            rows.append((panel, m, float(ci + 1 + (mi - 1.5) * 0.2), float(c)))
write('r16_hull.csv', ['panel', 'method', 'pos', 'n'], rows, fmt='{:.4g}')


# ---- r17: night-time light change (imitates Nature 2026, satellite imagery reveals increasing volatility in
# human night-time activity, Fig. 3b,c): total brightening (+) and dimming (−) radiance by longitude and by
# latitude for nine years, growing year by year (NOT VIIRS data).
rng = np.random.default_rng(1701)
lon = np.arange(-170, 171, 2.0)
lat = np.arange(-58, 71, 1.0)
peaks_lon = [(-100, 18, 2.4), (-80, 8, 1.2), (5, 14, 2.6), (45, 10, 3.0), (78, 9, 2.8), (115, 12, 3.6)]
peaks_lat = [(-25, 6, 1.5), (5, 5, 2.0), (22, 6, 8.0), (35, 7, 9.0), (50, 5, 4.0)]
rows = []
rows_lat = []
for k, yr in enumerate(range(2014, 2023)):
    g = (k + 1) / 9
    b = sum(a * np.exp(-((lon - c) / w) ** 2) for c, w, a in peaks_lon) * g * (1 + 0.08 * rng.normal(0, 1, len(lon)))
    d = -0.6 * sum(a * np.exp(-((lon - c - 4) / w) ** 2) for c, w, a in peaks_lon) * g * (1 + 0.08 * rng.normal(0, 1, len(lon)))
    rows += [(str(yr), float(x), float(max(p, 0)), float(min(q, 0))) for x, p, q in zip(lon, b, d)]
    b = sum(a * np.exp(-((lat - c) / w) ** 2) for c, w, a in peaks_lat) * g * (1 + 0.08 * rng.normal(0, 1, len(lat)))
    d = -0.55 * sum(a * np.exp(-((lat - c - 2) / w) ** 2) for c, w, a in peaks_lat) * g * (1 + 0.08 * rng.normal(0, 1, len(lat)))
    rows_lat += [(str(yr), float(y), float(max(p, 0)), float(min(q, 0))) for y, p, q in zip(lat, b, d)]
write('r17_lon.csv', ['year', 'lon', 'bright', 'dim'], rows, fmt='{:.4g}')
write('r17_lat.csv', ['year', 'lat', 'bright', 'dim'], rows_lat, fmt='{:.4g}')


# ---- r18: positional memory in limb regeneration (imitates Nature 2025, Fig. 3): stand-in two-channel
# images of limb buds (mCherry, TFP; noise shapes, NOT micrographs) and Prrx1>mCherry–Hand2 fluorescence of
# cells in four comparisons (normal vs ectopic ZRS>TFP, normal vs defective patterning).
rng = np.random.default_rng(1801)
for k, name in enumerate(('mosaic', 'control')):
    r = np.random.default_rng(1810 + k)
    H, W = 240, 300
    yy, xx = np.mgrid[0:H, 0:W]
    bud = np.exp(-(((xx - 130) / 120) ** 2 + ((yy - 130) / 95) ** 2) ** 2)
    red = bud * np.clip(0.4 + smooth(r.normal(0, 1, (H, W)), 15) * 8, 0, 1) * (0.9 if k == 0 else 0.6)
    tfp = bud * np.exp(-((xx - 210) / 50) ** 2) * (0.8 if k == 0 else 0.5) + (0.3 * bud * np.exp(-((xx - 70) / 30) ** 2) if k == 0 else 0)
    save16(f'r18_{name}_red', red + 0.02 * r.normal(0, 1, (H, W)))
    save16(f'r18_{name}_tfp', tfp + 0.02 * r.normal(0, 1, (H, W)))
rows = []
for g, mu, sd, n in (('normalZRS', 330, 90, 15), ('ectopicZRS', 930, 130, 14), ('normalLimb', 370, 110, 12), ('defectLimb', 880, 160, 13)):
    v = np.clip(rng.normal(mu, sd, n), 60, 1450)
    rows += [(g, float(a), float({'normalZRS': 1, 'ectopicZRS': 2, 'normalLimb': 3, 'defectLimb': 4}[g] + rng.uniform(-0.15, 0.15))) for a in v]
write('r18_hand2.csv', ['group', 'fluor', 'pos'], rows, fmt='{:.4g}')


# ---- r19: ancient DNA PCA (imitates Nature 2025, a genomic history of the North Pontic Region, Fig. 2a):
# individuals of 14 invented groups placed on PC1–PC2 along three clines (NOT real genotypes).
rng = np.random.default_rng(1901)
groups = [  # name, centre PC1, PC2, spread, n
    ('BHG', -0.031, 0.025, 0.0018, 18), ('LatviaHG', -0.024, 0.026, 0.0015, 10), ('UNHG', -0.010, 0.018, 0.0017, 22), ('EHG', 0.012, 0.022, 0.0013, 14),
    ('GK2', -0.002, 0.019, 0.0010, 5), ('Yamna', 0.011, 0.003, 0.0012, 40), ('BPgroup', 0.019, 0.007, 0.0012, 8), ('Usatove', 0.006, -0.010, 0.0025, 14),
    ('GlobAmph', -0.009, -0.014, 0.0012, 9), ('Trypillia', -0.002, -0.020, 0.0016, 30), ('Yunatsite', 0.002, -0.024, 0.0012, 16), ('Aknashen', 0.017, -0.019, 0.0012, 6),
    ('CHG', 0.020, -0.023, 0.0013, 4), ('Maikop', 0.024, -0.009, 0.0014, 7),
]
rows = []
for name, cx, cy, s, n in groups:
    for _ in range(n):
        rows.append((name, float(cx + rng.normal(0, s)), float(cy + rng.normal(0, s))))
write('r19_pca.csv', ['group', 'pc1', 'pc2'], rows, fmt='{:.5g}')


# ---- r20: lunar palaeomagnetism (imitates Nature 2025, a reinforced lunar dynamo recorded by Chang'e-6
# farside basalt, Fig. 3a,c,d): stepwise alternating-field (AF) demagnetization of one sample, its
# orthogonal projections, NRM lost against ARM and IRM lost, and the normalized decay of NRM, ARM and IRM.
rng = np.random.default_rng(2001)
af = np.concatenate([np.arange(0, 50.1, 2.0), np.arange(52, 150.1, 4.0)])
# a soft overprint gone by ~50 mT and a hard component lost steadily up to 150 mT
nrm = (20 * np.exp(-af / 12) + 12.2 * np.clip(1 - af / 170, 0, None)) * (1 + 0.01 * rng.normal(0, 1, len(af)))
nrm[0] = 32.2
# direction: stable component above 10 mT, a soft overprint below; components in 1e-10 A m²
dec = np.where(af < 10, 30 - af, 20) + rng.normal(0, 1.2, len(af)) + np.where(af > 50, rng.normal(0, 6, len(af)), 0)
inc = np.where(af < 10, 60 - 2 * af, 40) + rng.normal(0, 1.2, len(af)) + np.where(af > 50, rng.normal(0, 6, len(af)), 0)
x = nrm * np.cos(np.radians(inc)) * np.cos(np.radians(dec))
y = nrm * np.cos(np.radians(inc)) * np.sin(np.radians(dec))
z = nrm * np.sin(np.radians(inc))
arm = 25 * (0.55 * np.exp(-af / 15) + 0.45 * np.clip(1 - af / 175, 0, None))
irm = 1050 * (0.4 * np.exp(-af / 20) + 0.6 * np.clip(1 - af / 165, 0, None))
rows = [(float(a), float(b), float(c), float(d), float(e), float(f), float(g), 'low' if a <= 50 else 'high') for a, b, c, d, e, f, g in zip(af, x, y, z, nrm, arm, irm)]
write('r20_af.csv', ['af', 'x', 'y', 'z', 'nrm', 'arm', 'irm', 'step'], rows, fmt='{:.5g}')
# lost quantities from the first step (for the ARM and IRM methods), with the normalized decays
rows = []
for a, n_, ar, ir in zip(af, nrm, arm, irm):
    rows.append((float(a), float(nrm[0] - n_), float(arm[0] - ar), float(irm[0] - ir), float(n_ / nrm[0]), float(ar / arm[0]), float(ir / irm[0]), 'sel' if a >= 52 else 'no'))
write('r20_lost.csv', ['af', 'nrmLost', 'armLost', 'irmLost', 'nrmN', 'armN', 'irmN', 'sel'], rows, fmt='{:.5g}')
