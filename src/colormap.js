// The "ember" ramp: glowing warmth near the destination cooling into the
// night-blue of the basemap by 90 minutes.

export const STOPS = [
  [0, [255, 248, 210]],
  [15, [255, 208, 102]],
  [30, [252, 154, 92]],
  [45, [236, 102, 138]],
  [60, [168, 98, 188]],
  [75, [98, 106, 192]],
  [90, [56, 70, 124]],
];

export function colorFor(t) {
  if (t <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [t0, c0] = STOPS[i - 1];
      const [t1, c1] = STOPS[i];
      const k = (t - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * k),
        Math.round(c0[1] + (c1[1] - c0[1]) * k),
        Math.round(c0[2] + (c1[2] - c0[2]) * k),
      ];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

// Quarter-minute LUT for fast raster painting, 0..90 min.
export function buildLUT(maxT = 90) {
  const n = maxT * 4 + 1;
  const lut = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = colorFor(i / 4);
    lut[i * 3] = r;
    lut[i * 3 + 1] = g;
    lut[i * 3 + 2] = b;
  }
  return lut;
}

export function cssGradient() {
  const last = STOPS[STOPS.length - 1][0];
  return `linear-gradient(90deg, ${STOPS.map(([t, c]) => `rgb(${c.join(",")}) ${(t / last) * 100}%`).join(", ")})`;
}

export function cssColor(t) {
  const [r, g, b] = colorFor(Math.min(t, 90));
  return `rgb(${r},${g},${b})`;
}
