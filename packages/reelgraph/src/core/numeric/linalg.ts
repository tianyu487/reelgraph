/**
 * Small dense linear algebra for fitting: Householder least squares and the
 * singular values of a small matrix (one-sided Jacobi, accurate to working
 * precision). Matrices are row-major Float64Arrays.
 */

/**
 * Solves min ‖A x − b‖ for A (m × n, m ≥ n, full column rank) by Householder QR.
 * A and b are overwritten. Returns x, or null if R has a zero on its diagonal.
 */
export function lstsq(A: Float64Array, b: Float64Array, m: number, n: number): Float64Array | null {
  for (let k = 0; k < n; k++) {
    let norm = 0;
    for (let i = k; i < m; i++) norm = Math.hypot(norm, A[i * n + k]);
    if (norm === 0) return null;
    const alpha = A[k * n + k] > 0 ? -norm : norm;
    // v = a_k − alpha·e_k, stored in place
    A[k * n + k] -= alpha;
    let vv = 0;
    for (let i = k; i < m; i++) vv += A[i * n + k] ** 2;
    if (vv > 0) {
      for (let j = k + 1; j < n; j++) {
        let s = 0;
        for (let i = k; i < m; i++) s += A[i * n + k] * A[i * n + j];
        s = (2 * s) / vv;
        for (let i = k; i < m; i++) A[i * n + j] -= s * A[i * n + k];
      }
      let s = 0;
      for (let i = k; i < m; i++) s += A[i * n + k] * b[i];
      s = (2 * s) / vv;
      for (let i = k; i < m; i++) b[i] -= s * A[i * n + k];
    }
    A[k * n + k] = alpha;
  }
  const x = new Float64Array(n);
  for (let k = n - 1; k >= 0; k--) {
    let s = b[k];
    for (let j = k + 1; j < n; j++) s -= A[k * n + j] * x[j];
    const d = A[k * n + k];
    if (d === 0) return null;
    x[k] = s / d;
  }
  return x;
}

/**
 * Singular values and right singular vectors of A (m × n) by one-sided
 * Jacobi rotations (Demmel & Veselić 1992): σ to high relative accuracy.
 * Returns { s (descending), V (n × n, columns are the vectors) }.
 */
export function svd(Ain: ArrayLike<number>, m: number, n: number): { s: Float64Array; V: Float64Array } {
  const U = Float64Array.from(Ain);
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n - 1; p++)
      for (let q = p + 1; q < n; q++) {
        let a = 0, b = 0, c = 0;
        for (let i = 0; i < m; i++) {
          const up = U[i * n + p], uq = U[i * n + q];
          a += up * up;
          b += uq * uq;
          c += up * uq;
        }
        if (c === 0 || Math.abs(c) <= 1e-16 * Math.sqrt(a * b)) continue;
        off = Math.max(off, Math.abs(c) / Math.sqrt(a * b));
        const zeta = (b - a) / (2 * c);
        const t = Math.sign(zeta || 1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const cs = 1 / Math.sqrt(1 + t * t);
        const sn = cs * t;
        for (let i = 0; i < m; i++) {
          const up = U[i * n + p], uq = U[i * n + q];
          U[i * n + p] = cs * up - sn * uq;
          U[i * n + q] = sn * up + cs * uq;
        }
        for (let i = 0; i < n; i++) {
          const vp = V[i * n + p], vq = V[i * n + q];
          V[i * n + p] = cs * vp - sn * vq;
          V[i * n + q] = sn * vp + cs * vq;
        }
      }
    if (off <= 1e-16) break;
  }
  const s = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let a = 0;
    for (let i = 0; i < m; i++) a += U[i * n + j] ** 2;
    s[j] = Math.sqrt(a);
  }
  // sort descending, permuting V's columns
  const order = Array.from(s.keys()).sort((i, j) => s[j] - s[i]);
  const s2 = Float64Array.from(order, (j) => s[j]);
  const V2 = new Float64Array(n * n);
  order.forEach((j, k) => {
    for (let i = 0; i < n; i++) V2[i * n + k] = V[i * n + j];
  });
  return { s: s2, V: V2 };
}
