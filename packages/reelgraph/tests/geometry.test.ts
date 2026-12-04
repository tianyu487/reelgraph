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

import { cornerScale, rotateAbout, scaleAbout } from '../src/editor/geometry';

describe('transforming a group', () => {
  it('scales layers away from the fixed corner and grows each one', () => {
    // a 100x50 box whose centre is 150,75 away from the anchor at 0,0
    expect(scaleAbout(pose(100, 50, 100, 50), 0, 0, 2)).toEqual({ x: 250, y: 125, scale: 2 });
    // a layer on the anchor's corner stays touching it
    const out = scaleAbout(pose(0, 0, 100, 50), 0, 0, 0.5);
    const b = bounds({ ...pose(0, 0, 100, 50), ...out });
    expect([b.x, b.y, b.w, b.h]).toEqual([0, 0, 50, 25]);
  });

  it('turns layers around a point and adds the angle to their own', () => {
    const out = rotateAbout(pose(100, -10, 20, 20, { rotation: 170 }), 0, 0, 90);
    // centre 110,0 goes to 0,110
    expect(Math.round(out.x + 10)).toBe(0);
    expect(Math.round(out.y + 10)).toBe(110);
    expect(out.rotation).toBe(-100); // 260 wraps to -100
  });

  it('reads the scale from the pointer along the diagonal, never below 5%', () => {
    expect(cornerScale({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 200 })).toBe(2);
    expect(cornerScale({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 150, y: 50 })).toBe(1); // sideways: no change
    expect(cornerScale({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: -50, y: -50 })).toBe(0.05);
  });
});
