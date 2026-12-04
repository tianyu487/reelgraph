# Instructions for AI coding agents

This folder is a ReelGraph project. A video is defined by two layers:

- **Code layer** — `video.tsx` and `components/`. You write and rewrite this.
- **Canvas layer** — `canvas.json`. The user's manual adjustments, made in the visual
  editor. It is a JSON Merge Patch applied on top of the code layer, keyed by element id.

The user adjusts things by hand so they do not have to re-prompt you for small changes.
Your job is to change the code layer without destroying those adjustments.

## Rules

1. **Keep ids stable.** Asset ids, scene ids and layer ids are the keys the canvas layer
   attaches to. When you edit or regenerate `video.tsx`, reuse the existing ids for
   elements that are conceptually the same. Renaming an id detaches the user's adjustments
   from it. Only introduce a new id for a genuinely new element.

2. **Do not edit `canvas.json`** unless the user explicitly asks you to (for example
   "bake my canvas changes into the code"). Never delete it or reset it.

3. **Read `canvas.json` before large rewrites.** It tells you what the user cares
   about. If they moved `scenes.intro.layers.title`, they have opinions about that title.
   Values there override yours, so do not fight them by restructuring around the same field.

4. **Frames are pure.** A component may depend only on its props and on `useFrame()`.
   No `setTimeout`, `setInterval`, `requestAnimationFrame`, CSS `animation` or `transition`,
   `Date.now()`, or `Math.random()`. The exporter screenshots frame by frame; anything
   time-based that is not derived from the frame number will be wrong in the export.

5. **The document must be JSON.** Everything passed to `defineVideo` except `components`
   has to survive `JSON.stringify`: no functions, no JSX, no `undefined` inside arrays.
   Put behaviour in components and pass data to them through `component(name, props)`.

6. **Use the bundled fonts.** Text without a `fontFamily` already uses `fonts.sans`. When you
   set a font, use `fonts.sans` or `fonts.mono` from 'reelgraph' (in components:
   ``font: `700 28px ${fonts.mono}` ``). A system font name such as `Menlo` or `PingFang SC`
   renders differently, or not at all, on another machine.

7. **Register every component** you reference in `components: { ... }` of `defineVideo`.
   Give props sensible defaults so a component still renders with `{}`.

## API (import from `reelgraph`)

```ts
defineVideo({ name?, width, height, fps, components?, assets, scenes, sequence, tracks? })

text(value, { label? })                 // asset
image(src, { label? })                  // asset; src may be an imported file URL
video(src, { label? })                  // asset; its picture is a layer, its sound joins the mix
audio(src, { label? })                  // asset; sound only
captions(lines | srtText, { label? })   // asset: subtitles. lines = [{ start, end, text }] in SECONDS,
                                        // or the text of an .srt/.vtt file (import x from './a.srt?raw')
component(name, props?, { label? })     // asset rendered by a registered React component

scene({ label?, duration, background?, transition?, layers: { [layerId]: Layer } })
                              // transition: { type, duration? (frames, default 15) } = how this scene
                              // takes over from the previous one. type: 'fade' | 'fadeBlack' | 'slideLeft'
                              // | 'slideRight' | 'slideUp' | 'slideDown' | 'wipe' | 'zoom'
layer(assetId, {
  x, y, w, h,                 // video pixels
  rotation?, opacity?, scale?, z?,   // scale: around the box centre; z: higher is in front
  start?, duration?,          // frames, relative to the scene; no duration = until scene end
  enter?, exit?, animFrames?, // 'fade' | 'fadeUp' | 'fadeDown' | 'scale' | 'slideLeft' | 'slideRight'
  style?,                     // fontSize, color, fontWeight, align, valign, lineHeight,
                              // letterSpacing, fontFamily, fit, background, radius, padding
  media?,                     // video layers only: { from?, volume?, fadeIn?, fadeOut? }
  keyframes?,                 // { [frame]: { x?, y?, w?, h?, rotation?, opacity?, scale?, ease? } }
  group?, locked?,            // editing aids set from the canvas; they do not change the picture.
                              // Keep them if they are there; do not add them yourself.
})

// Keyframes. Keys are frame numbers counted from when the layer appears. Mention only the
// properties that change; each one is interpolated between the keyframes that mention it.
// `ease` describes the move INTO that keyframe: 'inOutCubic' (default) | 'outCubic' | 'inCubic'
// | 'linear' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'outBack' | 'hold'.
//   keyframes: { 0: { x: 96 }, [sec(1)]: { x: 400, ease: 'outBack' } }

// Sound. Media options are in SECONDS: from (offset into the file), volume (0..1), fadeIn, fadeOut.
audioLayer(assetId, { start?, duration?, from?, volume?, fadeIn?, fadeOut? })
                              // a sound inside one scene; goes in that scene's `layers`
track(assetId, { start?, duration?, from?, volume?, fadeIn?, fadeOut?, x?, y?, w?, h?, style? })
                              // a sound or subtitles over the whole video; goes in `tracks`,
                              // start/duration are frames of the whole video.
                              // For a captions asset, x y w h is the area (default: along the bottom)
                              // and style is the text style. A captions asset can also be a layer in a scene.

useFrame()   // { frame, fps, duration, width, height, videoWidth, videoHeight }
             // frame counts from the moment the layer appears; width/height are the layer box
interpolate(frame, [in0, in1], [out0, out1], easing?)
easing.{linear,inQuad,outQuad,inOutQuad,outCubic,inOutCubic,outBack}
spring({ frame, fps, stiffness?, damping?, mass? })   // 0 → 1
```

Media files: import them (`import clip from './assets/clip.mp4'`) or use a URL. Do not put
`<video>` or `<audio>` elements inside your own components: they would not be synchronised
with the timeline or included in the exported sound. Use `video()` / `audio()` assets instead.
Music that should continue across scene cuts must be a `track`, not an `audioLayer`.

Timing with transitions: during a transition both scenes play at once, so the finished video
is shorter than the sum of its scenes by the transition lengths. Do not add up scene durations
to place a `track`; leave its `duration` out to run until the end.

When you change an animation, keep the frame keys of existing keyframes where you can: the
user's manual edits are stored per keyframe (by frame number) and per property.

`sequence` lists scene ids in playback order. Scenes left out are drafts: visible on the
canvas, not rendered.

## Baking the canvas layer into code (only when asked)

Run `npm run bake` (add `-- --dry-run` to preview). It rewrites `video.tsx` in place with
the user's manual edits, empties `canvas.json` of everything it could write, and
guarantees the video itself does not change. Do not do this by hand, and do not run it unless
the user asks: the canvas layer is meant to stay.

Bake can only write into structure that is spelled out inside `defineVideo({...})`: object
literals and direct `scene(...)`, `layer(...)`, `track(...)`, `text(...)` etc. calls. Scenes or
layers produced by loops, spreads or your own helper functions cannot be baked and their edits
stay in `canvas.json`. Prefer writing scenes and layers out literally for that reason; use
loops for data inside components instead.

Subtitle lines are stored by start time (milliseconds), keyframes by frame number. If you
regenerate either, keep the times of existing entries where the content is the same, so the
user's corrections stay attached to them.

## Checking your work

```bash
npm run typecheck
npm run render     # writes out/video.mp4 and out/video.srt
```

The editor (`npm run dev`) reloads by itself when you save `video.tsx`.
