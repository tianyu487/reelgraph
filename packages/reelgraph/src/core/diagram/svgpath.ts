/**
 * Writing SVG path data with a fixed number of decimals: 4 decimals in mm is
 * 0.1 µm, far below the 0.01 mm tolerance, and keeps files small and stable.
 */

/** A number for SVG output: at most 4 decimals, no "-0", no trailing zeros. */
export function n(x: number): string {
  const r = Math.round(x * 1e4) / 1e4;
  return Object.is(r, -0) || r === 0 ? '0' : String(r);
}

/** fontkit-style commands → SVG path data, each point mapped by `map`. */
export function pathData(
  commands: { command: string; args: number[] }[],
  map: (x: number, y: number) => [number, number],
): string {
  let out = '';
  for (const { command, args } of commands) {
    const pts: string[] = [];
    for (let i = 0; i + 1 < args.length; i += 2) {
      const [x, y] = map(args[i], args[i + 1]);
      pts.push(`${n(x)} ${n(y)}`);
    }
    switch (command) {
      case 'moveTo':
        out += `M${pts[0]}`;
        break;
      case 'lineTo':
        out += `L${pts[0]}`;
        break;
      case 'quadraticCurveTo':
        out += `Q${pts.join(' ')}`;
        break;
      case 'bezierCurveTo':
        out += `C${pts.join(' ')}`;
        break;
      case 'closePath':
        out += 'Z';
        break;
    }
  }
  return out;
}

/** A polyline as path data. */
export function polyline(points: readonly (readonly [number, number])[], closed = false): string {
  if (!points.length) return '';
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('') + (closed ? 'Z' : '');
}
