"""Synthetic two-channel fluorescence images for micrograph.ts (illustrative, not measured data).

Nuclei (DAPI-like) and cytoplasm (actin-like) of ~30 cells, Poisson and read noise, 16-bit, stored as
ImageJ TIFFs with their pixel size (0.2 µm). 1000 × 750 pixels, enough for 300 ppi in the figure.
Run: python3 make.py (numpy, tifffile). Seeded, so the files are reproducible.
"""
import numpy as np
import tifffile

rng = np.random.default_rng(7)
H, W = 750, 1000
PX = 0.2  # µm
K = 2.5  # the cell shapes were designed on a 400 × 300 grid
yy, xx = np.mgrid[0:H, 0:W] / K


def blur(a, s):
    f = np.fft.rfft2(a)
    ky = np.fft.fftfreq(a.shape[0])[:, None]
    kx = np.fft.rfftfreq(a.shape[1])[None, :]
    return np.fft.irfft2(f * np.exp(-2 * (np.pi * s) ** 2 * (kx**2 + ky**2)), a.shape)


nuc = np.zeros((H, W))
cyt = np.zeros((H, W))
centres = []
while len(centres) < 30:
    c = rng.uniform([20, 20], [H / K - 20, W / K - 20])
    if all(np.hypot(*(c - d)) > 42 for d in centres):
        centres.append(c)
for cy, cx in centres:
    a, b, th = rng.uniform(9, 13), rng.uniform(7, 10), rng.uniform(0, np.pi)
    u = (xx - cx) * np.cos(th) + (yy - cy) * np.sin(th)
    v = -(xx - cx) * np.sin(th) + (yy - cy) * np.cos(th)
    r = (u / a) ** 2 + (v / b) ** 2
    nuc += (r < 1) * rng.uniform(0.7, 1.0)
    cell = (u / (a * 2.0)) ** 2 + (v / (b * 2.3)) ** 2
    cyt += ((cell < 1) & (r >= 1)) * rng.uniform(0.4, 0.8) * (1 + 0.6 * np.sin(u / 2.5) ** 2)
nuc = blur(nuc, 1.5 * K)
cyt = blur(cyt, 1.2 * K)


def camera(signal, peak, offset=100):
    photons = rng.poisson(np.clip(signal, 0, None) * peak + 5)
    return np.clip(photons + rng.normal(offset, 3, signal.shape), 0, 65535).astype(np.uint16)


meta = dict(imagej=True, resolution=(1 / PX, 1 / PX), metadata={'unit': 'um'}, compression='zlib')
tifffile.imwrite('nuclei.tif', camera(nuc, 3000), **meta)
tifffile.imwrite('actin.tif', camera(cyt, 1800), **meta)


# Per-nucleus measurements from the two images above (what the figure's panel d plots): nuclei are the
# connected regions of the DNA image above half its peak signal, away from the image border; area in µm²
# and the mean DNA and actin signal above the camera offset inside each region.
from scipy import ndimage

dna = tifffile.imread('nuclei.tif').astype(float) - 100
act = tifffile.imread('actin.tif').astype(float) - 100
mask = ndimage.gaussian_filter(dna, 1) > 1500
labels, n = ndimage.label(mask)
rows = []
for k in range(1, n + 1):
    region = labels == k
    ys, xs = np.nonzero(region)
    if ys.min() == 0 or xs.min() == 0 or ys.max() == H - 1 or xs.max() == W - 1 or region.sum() < 50:
        continue
    ring = ndimage.binary_dilation(region, iterations=12) & ~ndimage.binary_dilation(region, iterations=3)
    rows.append((region.sum() * PX * PX, dna[region].mean(), act[ring].mean()))
with open('../data/nuclei.csv', 'w') as f:
    f.write('# measured from images/nuclei.tif and images/actin.tif by images/make.py (synthetic example)\n')
    f.write('area,dna,actin\n')
    for a, d, c in rows:
        f.write(f'{a:.2f},{d:.1f},{c:.1f}\n')
