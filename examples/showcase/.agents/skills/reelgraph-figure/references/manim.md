# Manim clips with ReelGraph's numbers

Use Manim only for what ReelGraph does not do: camera moves through 3D scenes, morphing LaTeX,
long choreographed derivations. ReelGraph stays the source of every number, so a Manim clip and a
ReelGraph figure in the same video can never disagree.

## 1. Export the numbers

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json
```

The JSON has every quantity of the diagram at that time (parameters with the user's manual edits from
canvas.json, derived values, ODE states and events, fitted parameters):

```json
{ "diagram": "pendulum", "t": 1,
  "quantities": { "L": { "kind": "param", "si": 0.5, "value": 50, "unit": "cm", "label": "摆长" }, … } }
```

`si` is in SI units, `value` in the unit the figure shows it in. Run it again after the user changes
a parameter; never copy the numbers into the Python file by hand.

## 2. Read them in the scene

```python
import json
from manim import *

Q = json.load(open("manim/pendulum.json", encoding="utf-8"))["quantities"]
L = Q["L"]["si"]          # metres
T = Q["Texact"]["si"]     # seconds

class Swing(Scene):
    def construct(self):
        self.add(MathTex(rf"T = {Q['Texact']['value']:.3f}\,\mathrm{{s}}"))
```

Format numbers to the precision the figure shows them with, not more.

## 3. Render at the project's size and frame rate

```bash
manim render -qh --fps 30 -r 1920,1080 manim/swing.py Swing   # use the fps, width, height of defineVideo
```

Use the same background colour as the scene the clip goes into.

## 4. Import as a video layer

```ts
import swing from './assets/swing.mp4';
// assets:
swingClip: video(swing, { label: 'Manim：摆动推导' }),
// in a scene's layers:
swing: layer('swingClip', { x: 0, y: 0, w: 1920, h: 1080, media: { volume: 0 } }),
```

The clip's frames are synchronised with the timeline and exported with the video. Keep the
diagram layer and the clip side by side, or cut between them, as the story needs.

## Writing Manim code

If the user wants help writing Manim scenes, the community manim-skill can be added to the project
(`npx skills add awesome-skills/manim-skill`); ask before installing anything.
