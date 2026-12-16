/**
 * Compact letter display (Piepho 2004, "An algorithm for a letter-based representation of all-pairwise
 * comparisons", J. Comput. Graph. Stat. 13:456–466), the insert-and-absorb method R's multcompView uses.
 *
 * Start with one letter shared by every group. For each pair that differs, every letter column holding
 * both is split in two: one without the first group, one without the second. Then a column contained in
 * another is redundant and absorbed. At the end two groups share a letter exactly when they do not differ.
 * Letters are named a, b, c… in the order of the first group in each column.
 */
export function compactLetters(k: number, differ: readonly (readonly [number, number])[]): string[] {
  let cols: Set<number>[] = [new Set([...Array(k).keys()])];
  for (const [i, j] of differ) {
    const next: Set<number>[] = [];
    for (const c of cols) {
      if (c.has(i) && c.has(j)) {
        const a = new Set(c);
        a.delete(i);
        const b = new Set(c);
        b.delete(j);
        next.push(a, b);
      } else next.push(c);
    }
    // absorb: drop empty columns and those contained in another (keep one of equal ones)
    cols = next.filter((c, x) => c.size > 0 && !next.some((d, y) => y !== x && isSubset(c, d) && (c.size < d.size || y < x)));
  }
  cols.sort((a, b) => Math.min(...a) - Math.min(...b) || b.size - a.size);
  const names = 'abcdefghijklmnopqrstuvwxyz';
  if (cols.length > names.length) throw new Error(`需要 ${cols.length} 个字母，超过 26 个`);
  return [...Array(k).keys()].map((g) => cols.flatMap((c, x) => (c.has(g) ? [names[x]] : [])).join(''));
}

const isSubset = (a: Set<number>, b: Set<number>) => [...a].every((x) => b.has(x));
