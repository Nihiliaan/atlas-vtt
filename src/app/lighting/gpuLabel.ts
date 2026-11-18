import { readGpuFacts } from '../services/gpuFacts';

/** The renderer string Chromium reports of a device's graphics, e.g. "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A788) Direct3D11 vs_5_0 ps_5_0, D3D11)". */
const ANGLE = /^ANGLE \(([^,]+), (.*)\)$/;
/** The API words that follow a device's name in an ANGLE string ("Apple M1" keeps "Metal Renderer" by the lookbehind). */
const ANGLE_API = /\s+(?:Direct3D\d+|OpenGL|Vulkan|Metal(?! Renderer))\S*/;
/** The device id after a name ("Intel(R) UHD Graphics (0x0000A788)"), which says nothing to a user. */
const DEVICE_ID = /\s+\(0x[0-9a-fA-F]+\)$/;
/** How Apple's ANGLE wraps its name ("ANGLE Metal Renderer: Apple M1, Unspecified Version"). */
const APPLE_ANGLE = /^ANGLE Metal Renderer:\s*(.+?)\s*,\s*Unspecified.*$/;

let label: string | null | undefined;

/**
 * The name of the graphics this view draws with ("Intel(R) UHD Graphics"), as the device reports
 * it, read once and kept: the settings page shows it, so a map lit slowly on graphics built into
 * the processor says so itself. Null where the device tells nothing (no WebGL 2, so no lighting
 * either).
 */
export function gpuLabel(): string | null {
  if (label === undefined) label = nameOf(readGpuFacts()?.renderer ?? null);
  return label;
}

/** The GPU's own name out of Chromium's renderer string, or the string as it is where it is no ANGLE's. */
function nameOf(renderer: string | null): string | null {
  if (renderer === null || renderer === '') return null;
  const angle = ANGLE.exec(renderer);
  if (!angle) return renderer;
  const description = angle[2] ?? '';
  const apple = APPLE_ANGLE.exec(description);
  const named = apple?.[1] ?? description.split(ANGLE_API)[0]?.trim() ?? description;
  return named.replace(DEVICE_ID, '').trim() || renderer;
}
