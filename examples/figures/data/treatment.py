"""Synthetic example data for stats.ts (not measurements).

Three groups of 8 animals (ctrl, low, high dose), organ mass drawn from normal distributions with
means 20, 23 and 28 mg and standard deviations 2.5, 3 and 4 mg (unequal on purpose: Welch's test),
seed 7. `pos` is the horizontal position of each point in the strip plot: the group's index
(1, 2, 3) plus a fixed jitter of ±0.15, so the points do not hide each other.

Run: python3 -I data/treatment.py > data/treatment.csv
"""
import numpy as np

rng = np.random.default_rng(7)
groups = [('ctrl', 20.0, 2.5), ('low', 23.0, 3.0), ('high', 28.0, 4.0)]
n = 8
jitter = np.linspace(-0.15, 0.15, n)
print('# 合成示例数据（不是测量值）：三组各 8 只，器官质量取自均值 20、23、28 mg，标准差 2.5、3、4 mg 的正态分布（随机种子 7）；pos 是散点的横坐标（组序号 ± 0.15 的固定抖动）。生成脚本：data/treatment.py')
print('group,subject,mass,pos')
k = 0
for gi, (name, mu, sd) in enumerate(groups, start=1):
    values = rng.normal(mu, sd, n)
    for i, v in enumerate(values):
        k += 1
        print(f'{name},a{k},{v:.2f},{gi + jitter[i]:.4f}')
