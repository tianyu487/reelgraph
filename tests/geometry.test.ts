import { describe, expect, it } from 'vitest';
import { alignOffsets, bounds, distributeOffsets, union } from '../src/editor/geometry';

const pose = (x: number, y: number, w: number, h: number, extra = {}) => ({ x, y, w, h, rotation: 0, opacity: 1, scale: 1, ...extra });

describe('bounds', () => {
  it('is the box itself when nothing is rotated or scaled', () => {
    expect(bounds(pose(10, 20, 100, 50))).toEqual({ x: 10, y: 20, w: 100, h: 50 });
  });

  it('grows around the centre with scale', () => {
    expect(bounds(pose(0, 0, 100, 50, { scale: 2 }))).toEqual({ x: -50, y: -25, w: 200, h: 100 });
  });

  it('encloses a rotated box', () => {
    const b = bounds(pose(0, 0, 100, 50, { rotation: 90 }));
    expect([b.x, b.y, b.w, b.h].map((n) => Math.round(n))).toEqual([25, -25, 50, 100]);
  });
});

describe('aligning', () => {
  const boxes = [
    { x: 0, y: 0, w: 100, h: 40 },
    { x: 300, y: 100, w: 50, h: 80 },
  ];
  const frame = union(boxes); // 0,0 .. 350,180

  it('lines boxes up on each edge and centre of the frame', () => {
    expect(alignOffsets(boxes, frame, 'left')).toEqual([[0, 0], [-300, 0]]);
    expect(alignOffsets(boxes, frame, 'right')).toEqual([[250, 0], [0, 0]]);
    expect(alignOffsets(boxes, frame, 'centre')).toEqual([[125, 0], [-150, 0]]);
    expect(alignOffsets(boxes, frame, 'top')).toEqual([[0, 0], [0, -100]]);
    expect(alignOffsets(boxes, frame, 'bottom')).toEqual([[0, 140], [0, 0]]);
    expect(alignOffsets(boxes, frame, 'middle')).toEqual([[0, 70], [0, -50]]);
  });

  it('centres a single box in the video frame', () => {
    expect(alignOffsets([boxes[1]], { x: 0, y: 0, w: 1280, h: 720 }, 'centre')).toEqual([[315, 0]]);
  });
});

describe('distributing', () => {
  it('makes the gaps equal and leaves the outer two alone, whatever order they are given in', () => {
    const boxes = [
      { x: 500, y: 0, w: 100, h: 10 }, // rightmost
      { x: 0, y: 0, w: 100, h: 10 }, // leftmost
      { x: 110, y: 0, w: 100, h: 10 }, // in between, too far left
    ];
    // span 600, boxes take 300, so two gaps of 150: the middle one belongs at x = 250
    expect(distributeOffsets(boxes, 'x')).toEqual([0, 0, 140]);
  });

  it('does nothing with fewer than three', () => {
    expect(distributeOffsets([{ x: 0, y: 0, w: 1, h: 1 }, { x: 9, y: 0, w: 1, h: 1 }], 'x')).toEqual([0, 0]);
  });
});
