import { defineVideo, layer, scene } from 'reelgraph';
import { badColour, badCover, badText, badUnit } from './bad';
const box = { x: 0, y: 0, w: 1920, h: 1080 };
export default defineVideo({
  name: 'checks-demo', width: 1920, height: 1080, fps: 30,
  assets: { badText, badCover, badColour, badUnit },
  scenes: { s: scene({ duration: 30, layers: { a: layer('badText', box) } }) },
  sequence: ['s'],
});
