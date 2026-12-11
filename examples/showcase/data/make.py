"""
Illustrative data for the showcase (not measurements): a cell-viability assay of a fictional compound RG-7,
alone and with a fictional sensitiser S. Run `python3 data/make.py` to write the two CSV files again;
the seed fixes every value.

dose.csv      9 concentrations x 3 wells x 2 conditions; viability in % of the vehicle wells.
              Drawn from four-parameter logistic curves with noise of 3 % + 3 % of the value.
endpoint.csv  viability at 1 uM, 6 wells per group (vehicle, S alone, RG-7, RG-7 + S). `x` is where a well is
              drawn: the group's position (1-4) plus a fixed offset per well (-0.15 ... +0.15), so the six points
              of a group sit side by side instead of on top of each other.
"""
import csv
import os

import numpy as np

rng = np.random.default_rng(7)
here = os.path.dirname(os.path.abspath(__file__))


def logistic(c, bottom, top, ic50, h):
    return bottom + (top - bottom) / (1 + (c / ic50) ** h)


true = {
    'mono': dict(bottom=6.0, top=100.0, ic50=2.2, h=1.1),
    'combo': dict(bottom=4.0, top=98.0, ic50=0.28, h=1.3),
}
concs = [0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30]

with open(os.path.join(here, 'dose.csv'), 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(['condition', 'conc', 'well', 'viability'])
    for cond, p in true.items():
        for c in concs:
            mean = logistic(c, **p)
            for well in (1, 2, 3):
                v = mean + rng.normal(0, 3 + 0.03 * mean)
                w.writerow([cond, c, well, f'{v:.1f}'])

groups = {'vehicle': (100, 4), 'S': (96, 5), 'RG7': (68, 6), 'RG7S': (23, 5)}
with open(os.path.join(here, 'endpoint.csv'), 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(['group', 'well', 'x', 'viability'])
    for k, (g, (m, s)) in enumerate(groups.items()):
        for well in range(1, 7):
            w.writerow([g, well, f'{k + 1 + (well - 3.5) * 0.06:.2f}', f'{m + rng.normal(0, s):.1f}'])
