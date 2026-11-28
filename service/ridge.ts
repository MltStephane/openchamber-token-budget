// Ridge regression pulled toward 1, and how much of each coefficient the data set. Pure maths: no I/O.

/** Inverts a small symmetric positive definite matrix (Gauss-Jordan). */
export const invert = (matrix: number[][]): number[][] | null => {
  const size = matrix.length;
  const a = matrix.map((row, i) => [...row, ...Array.from({ length: size }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row;
    if (Math.abs(a[pivot]![col]!) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    const scale = a[col]![col]!;
    for (let j = 0; j < 2 * size; j += 1) a[col]![j]! /= scale;
    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = a[row]![col]!;
      for (let j = 0; j < 2 * size; j += 1) a[row]![j]! -= factor * a[col]![j]!;
    }
  }
  return a.map((row) => row.slice(size));
};

/**
 * Non-negative ridge regression pulled toward 1: minimises
 * Σ (d - X·u)² / variance + strength · Σ (u - 1)², by coordinate descent.
 */
export const fitTowardOne = (features: number[][], targets: number[], variances: number[], start: number[], strength: number) => {
  const u = [...start];
  for (let round = 0; round < 200; round += 1) {
    let moved = 0;
    for (let k = 0; k < u.length; k += 1) {
      let num = strength;
      let den = strength;
      for (let c = 0; c < targets.length; c += 1) {
        const row = features[c]!;
        let others = 0;
        for (let j = 0; j < u.length; j += 1) if (j !== k) others += row[j]! * u[j]!;
        num += (row[k]! * (targets[c]! - others)) / variances[c]!;
        den += (row[k]! * row[k]!) / variances[c]!;
      }
      const next = Math.max(0, num / den);
      moved = Math.max(moved, Math.abs(next - u[k]!));
      u[k] = next;
    }
    if (moved < 1e-7) break;
  }
  return u;
};

/** Share of each coefficient set by the data rather than the prior, from the posterior covariance. */
export const confidenceOf = (features: number[][], variances: number[], strength: number): number[] => {
  const size = features[0]?.length ?? 0;
  const precision = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => {
    let sum = i === j ? strength : 0;
    features.forEach((row, c) => { sum += (row[i]! * row[j]!) / variances[c]!; });
    return sum;
  }));
  const inverse = invert(precision);
  if (!inverse) return Array(size).fill(0);
  return inverse.map((row, i) => Math.min(1, Math.max(0, 1 - strength * row[i]!)));
};
