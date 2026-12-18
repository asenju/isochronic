// Web-Mercator helpers. World coordinates used across the app:
//   wx = longitude in degrees
//   wy = -mercY(lat) / D2R   (degree-equivalent units, y grows southward)
// This keeps x/y conformal so a uniform screen scale has no aspect distortion.

export const D2R = Math.PI / 180;

export const mercY = (lat) => Math.asinh(Math.tan(lat * D2R));
export const invMercY = (y) => Math.atan(Math.sinh(y)) / D2R;

export const toWorld = (lon, lat) => [lon, -mercY(lat) / D2R];
export const worldToLonLat = (wx, wy) => [wx, invMercY(-wy * D2R)];
