---
tags: [skill-creator]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

给 Science 投稿：用 data/damped.csv（列 t 秒、x 厘米）做一张新的双栏图示 dampedScience，上面是数据点加阻尼振动拟合 A·e^(-γt)·cos(2πt/T) 和 95% 置信带，下面是残差，把拟合出的衰减率写在图上。
