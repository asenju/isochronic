// Marching squares over the travel-time field. Samples sit at cell centers
// (grid coords: x = col + 0.5, y = row + 0.5). Returns a flat array of line
// segments [x1,y1,x2,y2,...]; squares touching water/unreached cells are
// skipped so contours stop cleanly at the shoreline instead of hugging it.

export function contourSegments(field, cols, rows, T) {
  const segs = [];
  for (let r = 0; r < rows - 1; r++) {
    const r0 = r * cols;
    const r1 = (r + 1) * cols;
    for (let c = 0; c < cols - 1; c++) {
      const v0 = field[r0 + c];       // top-left
      const v1 = field[r0 + c + 1];   // top-right
      const v2 = field[r1 + c + 1];   // bottom-right
      const v3 = field[r1 + c];       // bottom-left
      if (!(isFinite(v0) && isFinite(v1) && isFinite(v2) && isFinite(v3))) continue;
      let m = 0;
      if (v0 < T) m |= 1;
      if (v1 < T) m |= 2;
      if (v2 < T) m |= 4;
      if (v3 < T) m |= 8;
      if (m === 0 || m === 15) continue;

      const x = c + 0.5;
      const y = r + 0.5;
      // interpolated crossing points on each square edge
      const top = () => [x + (T - v0) / (v1 - v0), y];
      const right = () => [x + 1, y + (T - v1) / (v2 - v1)];
      const bottom = () => [x + (T - v3) / (v2 - v3), y + 1];
      const left = () => [x, y + (T - v0) / (v3 - v0)];

      const put = (p, q) => segs.push(p[0], p[1], q[0], q[1]);

      switch (m) {
        case 1: case 14: put(left(), top()); break;
        case 2: case 13: put(top(), right()); break;
        case 3: case 12: put(left(), right()); break;
        case 4: case 11: put(right(), bottom()); break;
        case 6: case 9: put(top(), bottom()); break;
        case 7: case 8: put(left(), bottom()); break;
        case 5: case 10: {
          const center = (v0 + v1 + v2 + v3) / 4;
          const inside = center < T;
          if ((m === 5) === inside) {
            put(left(), top());
            put(right(), bottom());
          } else {
            put(top(), right());
            put(left(), bottom());
          }
          break;
        }
      }
    }
  }
  return segs;
}

// Light separable blur over finite land values only; keeps shoreline crisp.
export function smoothField(field, cols, rows, passes = 1) {
  let src = field;
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(src.length).fill(Infinity);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!isFinite(src[i])) continue;
        let sum = src[i] * 2;
        let wsum = 2;
        if (c > 0 && isFinite(src[i - 1])) { sum += src[i - 1]; wsum++; }
        if (c < cols - 1 && isFinite(src[i + 1])) { sum += src[i + 1]; wsum++; }
        if (r > 0 && isFinite(src[i - cols])) { sum += src[i - cols]; wsum++; }
        if (r < rows - 1 && isFinite(src[i + cols])) { sum += src[i + cols]; wsum++; }
        out[i] = sum / wsum;
      }
    }
    src = out;
  }
  return src;
}
