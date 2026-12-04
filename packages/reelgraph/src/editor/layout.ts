import type { VideoDoc } from '../core/types';

export type Positions = Record<string, { x: number; y: number }>;

const COLUMN = 340;
const SCENE_X = 300;
const ASSET_TOP = 310;
const ASSET_GAP = 16;
const ASSET_HEIGHT = { text: 126, image: 166, video: 176, audio: 104, captions: 112, component: 96, diagram: 166 } as const;

/**
 * Positions for every node on the flow canvas. Nodes the user has dragged keep
 * their saved position (doc.layout); everything else is arranged automatically:
 * scenes left to right in playback order, each scene's assets in a column below
 * and to the left of it, so the wires into a scene stay short. The output's
 * sound tracks are placed the same way.
 */
export function flowPositions(doc: VideoDoc): Positions {
  const out: Positions = {};
  const drafts = Object.keys(doc.scenes).filter((id) => !doc.sequence.includes(id));
  const placed = new Set<string>();

  const placeScene = (id: string, column: number) => {
    const x = column * COLUMN + SCENE_X;
    out[`scene:${id}`] = { x, y: 0 };
    let y = ASSET_TOP;
    for (const layer of Object.values(doc.scenes[id]?.layers ?? {})) {
      const asset = doc.assets[layer.asset];
      if (!asset || placed.has(layer.asset)) continue;
      placed.add(layer.asset);
      out[`asset:${layer.asset}`] = { x: x - 290, y };
      y += ASSET_HEIGHT[asset.type] + ASSET_GAP;
    }
  };

  doc.sequence.forEach((id, i) => placeScene(id, i));
  out.output = { x: doc.sequence.length * COLUMN + SCENE_X, y: 0 };

  // Sounds wired to the output sit below and to the left of it, like a scene's assets.
  let trackY = ASSET_TOP;
  for (const track of Object.values(doc.tracks ?? {})) {
    const asset = doc.assets[track.asset];
    if (!asset || placed.has(track.asset)) continue;
    placed.add(track.asset);
    out[`asset:${track.asset}`] = { x: out.output.x - 290, y: trackY };
    trackY += ASSET_HEIGHT[asset.type] + ASSET_GAP;
  }
  drafts.forEach((id, i) => placeScene(id, doc.sequence.length + 1 + i));

  // Assets used by no scene (including audio wired only to the output) line up on the far left.
  let y = ASSET_TOP;
  for (const [id, asset] of Object.entries(doc.assets)) {
    if (placed.has(id)) continue;
    out[`asset:${id}`] = { x: SCENE_X - 290 - 280, y };
    y += ASSET_HEIGHT[asset.type] + ASSET_GAP;
  }

  return { ...out, ...(doc.layout ?? {}) };
}
