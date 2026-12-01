/**
 * Shared GLSL ES 3.00 helpers for 3D height-aware lighting & sight:
 * samples terrain ground elevation and tests 3D ray-segment intersections against finite-height walls.
 */
export const HEIGHT_3D_GLSL = `
uniform float uHasTerrain;
uniform vec4 uTerrainRect;
uniform sampler2D uTerrainElev;
uniform int uFiniteWallCount;
uniform sampler2D uFiniteWalls;

float terrainElevAt(vec2 w) {
  if (uHasTerrain < 0.5) return 0.0;
  vec2 uv = clamp((w - uTerrainRect.xy) / uTerrainRect.zw, vec2(0.0), vec2(1.0));
  return textureLod(uTerrainElev, uv, 0.0).r;
}

bool finiteWallBlocks(vec2 sx, float sz, vec2 tx, float tz, int idx) {
  vec4 seg = texelFetch(uFiniteWalls, ivec2(idx * 2, 0), 0);
  vec4 meta = texelFetch(uFiniteWalls, ivec2(idx * 2 + 1, 0), 0);
  vec2 w = seg.zw - seg.xy;
  if (meta.z != 0.0) {
    float crossSide = w.x * (sx.y - seg.y) - w.y * (sx.x - seg.x);
    if (crossSide * meta.z < 0.0) return false;
  }
  vec2 r = tx - sx;
  float denom = r.x * w.y - r.y * w.x;
  if (abs(denom) < 1e-6) return false;
  vec2 d = seg.xy - sx;
  float u = (d.x * w.y - d.y * w.x) / denom;
  float v = (d.x * r.y - d.y * r.x) / denom;
  if (u <= 1e-4 || u >= 1.0 - 1e-4 || v < -1e-4 || v > 1.0 + 1e-4) return false;
  float z = mix(sz, tz, u);
  return z >= meta.x - 1e-4 && z <= meta.y + 1e-4;
}

bool finiteWallsClear(vec2 sx, float sz, vec2 tx, float tz) {
  for (int i = 0; i < uFiniteWallCount; i++) {
    if (finiteWallBlocks(sx, sz, tx, tz, i)) return false;
  }
  return true;
}
`;
