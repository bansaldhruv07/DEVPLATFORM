/** Scale a vector to length 1, so that a dot product equals cosine similarity. */
export const normalize = (vector: number[]): number[] => {
  const length = Math.hypot(...vector);
  return length === 0 ? vector : vector.map((value) => value / length);
};

export const dot = (a: number[], b: number[]): number => {
  let sum = 0;
  const size = Math.min(a.length, b.length);
  for (let i = 0; i < size; i++) sum += a[i] * b[i];
  return sum;
};
