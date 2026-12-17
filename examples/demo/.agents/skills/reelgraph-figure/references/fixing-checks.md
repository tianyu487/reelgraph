# Reading and fixing check messages

`npx reelgraph check` prints errors (the project fails, exit code 1) and warnings (suggestions).
`npx reelgraph figure --strict` adds the journal preset rules and writes nothing while anything
fails. The fix is always to the figure, the data or the honest parameter range — never to the check.

## Compile errors — `图示 id：…`

Units that do not add up, an unknown name, a bare number without a unit, a data row outside a plot
range, a log axis given a value ≤ 0, a fit that did not converge. The message names the path
(`objects.curve.fn`) and what is wrong. Read the unit arithmetic: `'k * x'` with k in N/m and x in
cm is a force; adding it to a length is a real mistake in the formula, not a typing problem.

- **Data outside the range**: widen the axis range or check the data file. Never drop rows.
- **Fit did not converge / parameter undetermined**: better starting values (`starts: [...]`), a
  simpler model, or more data. Do not fix a parameter just to make the error go away unless the
  user says its value is known.

## Failed checks — `图示 id 的检查未通过（checks[i]）：…`

Your own `checks`: the figure contradicts a condition you said it must meet (`attached`, `holds`,
`inside`, `noOverlap`). Change parameters or geometry until it holds; if the condition itself was
wrong, fix the condition and say why in its message.

## Range and time scans — `在取值范围内检查未通过 … p = … 时` / `在 t = … s 起`

The figure is valid at its default values but breaks somewhere in a parameter's `min`–`max` or
during the time a video layer shows it. Either the range claims more than the figure can show
(narrow it to what is physically meaningful, and only that) or the drawing has to adapt (derive the
size from the parameter). `参数 p 出现在检查里，但没有取值范围` means a parameter used by a check
needs `min` and `max`.

## Automatic ODE accuracy self-check — `自动的微分方程精度自检`

Solved again at a tenth of the tolerance, the drawing moved by more than 0.01 mm. The equation is
stiff or the time span long: tighten `rtol` on the `ode` (default 1e-10), shorten `to`, or check the rates
for a discontinuity. Never replace the equation with an approximation to silence it.

## Automatic text collision check — `自动的文字碰撞检查`

| Message | Meaning | Fix |
|---|---|---|
| `"text"（a） 被 b 的线条穿过` | a curve, axis or shape crosses the text | move the label, use a plot frame (tick labels sit outside the box), move a legend to empty space, shorten the curve's range |
| `"x"（a） 与 "y"（b） 重叠` | two texts overlap | move one; for crowded axis numbers use fewer `ticks` |
| `"text"（a） 超出画幅` | text leaves the page | move it in or enlarge `size` |
| `"text"（a） 有一部分被后画的 b 盖住` | a shape or arrow head drawn after the text covers part of it | write the text after it, move it, end the arrow before the text, or give the shape `fill: 'none'` |

The project check runs it at the figure's time, with each parameter alone at both ends of its range,
and at 60 moments of every video layer that shows the figure, so a label that is clear now but crossed
when `A = 0` or halfway through the animation is reported with that value or time. A line drawn
*before* an opaque filled shape (a dashed rest line under a block, a wire under a round ⊕ node) is hidden
where the shape covers it and does not count: put such guide lines before the shapes in `objects`. A vector of zero length (no
friction at μ = 0) draws no label.

`overlap: true` on an object exempts it. Use it only where text on a line is the intended design
(a label written along a dimension line), never to silence a real collision.

## Automatic connection checks — `自动的连线贴边检查`, `自动的箭头悬空检查`

| Message | Meaning | Fix |
|---|---|---|
| `a 有 N mm 贴着 b 的边线走` | a connector, arrow or open polyline runs along the outline of a box in a like colour, where it cannot be seen | another `route`, other anchors (`'c.right'` to `'d.right'` with `route: 'elbow'` loops outside), or move the line off the outline |
| `箭头悬空：a 的箭头（终点）离 b 还差 N mm` | a `line` fixed at its other end stops 0.3–3 mm short of b | `connector` to b, or end the line on b's edge |

Two clearly different colours (a red arrow on a gray dashed edge) count as visible. Arrows that end at
text, float between two objects, or point more than 3 mm into open space are not reported; the
hanging-arrow check runs at the figure's own values only, so an arrow growing towards its target in an
animation is fine.

## Keys written twice — `…：第 N 行的 c1 在同一个对象里第 M 行已经写过`

Two objects (or frames, data tables) with one name in the same object literal: JavaScript keeps only
the last, so the first disappears from the figure. Common in generated code. Rename one.

## Colour suggestions — `图示 id（建议）：…`

Warnings, not failures, because colour choice can be justified. Act on them unless you can say why
not:

- `对比度是 2.3:1，低于 WCAG 的 4.5:1` — text too light; use `gray` (#767676) or darker.
- `在灰度下亮度只差 …` — two series that differ only by colour look the same printed in gray.
- `对红绿色盲读者几乎是同一种颜色` — same for deuteranopes (about 1 in 20 men).

For the last two, give one series a dash (`dash: true`), a different marker or a direct label; or
take two palette colours far apart in lightness (`blue` with `orange`, `black` with `sky`).

## Images

| Message | Fix |
|---|---|
| `图像会被拉伸……高应为 N mm` | use `imageFrame` (it computes the height) or set the box to that height; never stretch an image |
| `坐标系的范围超出了图像` | the region asks for pixels the image does not have: move or shrink `region` |
| `文件里记录的像素尺寸是 …，与这里写的 … 不一致` | the file's calibration (ImageJ) wins unless you know it is wrong: check the objective and camera, then fix `pixelSize` |
| `浮点图像要写显示范围` | give `range: [black, white]` in the stored values |
| `比例尺……放不进` | a shorter bar (round numbers: 1, 2, 5, 10, 20, 50 µm) |
| `压在图像 … 的边上` (collision) | text half on an image: move it fully inside (an overlay) or fully outside |
| `每英寸只有 N 个像素` (suggestion) | a higher-resolution original, or a smaller panel (the message gives the widest size at 300 ppi) |
| `与下面像素的对比度只有 …` (suggestion) | move the label to a darker/lighter part of the image or outside, or change its colour |

## Journal preset — from `figure`

`Nature 单栏：宽度应为 89 mm`, `文字不小于 5 pt`, `一张图里的字号不超过 3 种`, `面板字母应是 10 pt 粗体、大写`,
`线宽不小于 0.5 pt`, `最终稿要求文字保留为文字` (submit the PDF, not SVG/PNG). Set the sizes in the
diagram, not by scaling the export: a figure drawn at 183 mm and shrunk to 89 mm has 2-pt text.
See journal-rules.md.
