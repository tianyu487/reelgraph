# 第 8 章用的错误示例

`bad.ts` 里每张图都故意犯一个错，`npx reelgraph check` 会逐一报出。导览视频展示这些图的 PNG 和检查给出的提示：

```bash
cd examples/tour/checks-demo
node ../../../packages/reelgraph/bin/reelgraph.mjs check
for f in badText badCover badColour; do node ../../../packages/reelgraph/bin/reelgraph.mjs figure $f --format png --out ../images; done
python3 deuteranopia.py   # 红绿色盲（绿色盲）模拟图：Machado 等 2009
```

`badUnit` 画不出来：编译时就报单位错误，所以只有提示，没有图。
