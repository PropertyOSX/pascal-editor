// The showroom is rendered once with neutral grey walls (albedo WALL_ALBEDO) and a black-and-white
// picture of where the walls are. Painting a wall a new colour multiplies the lit grey wall by
// (new albedo / grey albedo) in linear light, so shadows, light falloff and texture stay as rendered.
export const WALL_ALBEDO = 0.6

const toLinear = (channel: number) => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const toSrgb = (linear: number) => {
  const c = Math.min(1, Math.max(0, linear))
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
}

const LINEAR = Array.from({ length: 256 }, (_, i) => toLinear(i))

export function parseHex(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const value = Number.parseInt(match[1]!, 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/**
 * Writes the recoloured showroom into `out` (RGBA bytes). `base` and `mask` are the same size; a
 * mask pixel of 255 is wall, 0 is anything else, and values between blend along the wall edges.
 */
export function recolour(
  base: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  colour: [number, number, number],
  out: Uint8ClampedArray,
) {
  const target = colour.map((channel) => LINEAR[channel]! / WALL_ALBEDO)
  for (let i = 0; i < base.length; i += 4) {
    const weight = mask[i]! / 255
    for (let c = 0; c < 3; c++) {
      const lit = LINEAR[base[i + c]!]!
      const painted = lit * target[c]!
      out[i + c] = toSrgb(lit + (painted - lit) * weight)
    }
    out[i + 3] = 255
  }
}
