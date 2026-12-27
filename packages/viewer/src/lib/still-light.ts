import {
  type Camera,
  CustomBlending,
  HalfFloatType,
  type Object3D,
  OneMinusSrcAlphaFactor,
  SrcAlphaFactor,
  type Texture,
  Vector2,
} from 'three'
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js'
import { ssgi } from 'three/addons/tsl/display/SSGINode.js'
import { ssr } from 'three/addons/tsl/display/SSRNode.js'
import { mix, sample, screenUV, smoothstep, texture, uniform, vec3, vec4 } from 'three/tsl'
import { NodeMaterial, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu'
import { unpackRGBToNormal } from './tsl-compat'

/** Passes averaged into the still picture: SSGI's temporal pattern repeats after 12. */
export const STILL_LIGHT_PASSES = 12
/** How long the view must hold still before the light is worked out. */
export const STILL_LIGHT_DELAY_MS = 350
const FADE_MS = 350
/** Reflections at a glancing angle on a smooth, non-metal surface. */
const REFLECT = 0.55

type N = any

const drawingSize = new Vector2()

/**
 * Decides when the still light runs. Pure, so the policy is testable: any change restarts the
 * wait, the passes run once the view has held still, and nothing runs after the last one.
 */
export class StillLightClock {
  private signature = Number.NaN
  private changedAt = 0
  private shownAt = 0
  pass = 0

  /** Notes this frame's view. Returns whether it changed. */
  observe(signature: number, now: number): boolean {
    if (Object.is(signature, this.signature)) return false
    this.signature = signature
    this.changedAt = now
    this.pass = 0
    return true
  }

  /** Whether a pass should run now. */
  due(now: number): boolean {
    return this.pass < STILL_LIGHT_PASSES && now - this.changedAt >= STILL_LIGHT_DELAY_MS
  }

  advance(now: number): void {
    this.pass++
    if (this.pass === STILL_LIGHT_PASSES) this.shownAt = now
  }

  /** 0 while moving or still working, easing to 1 once the light is ready. */
  strength(now: number): number {
    if (this.pass < STILL_LIGHT_PASSES) return 0
    return Math.min(1, Math.max(0, (now - this.shownAt) / FADE_MS))
  }

  /** Whether more frames are needed. */
  busy(now: number): boolean {
    return this.pass < STILL_LIGHT_PASSES || this.strength(now) < 1
  }
}

/** Mixes numbers into one, order dependent. */
export function hashNumbers(hash: number, values: ArrayLike<number>): number {
  let next = hash
  for (let i = 0; i < values.length; i++) {
    next = Math.imul(next ^ Math.round(values[i]! * 1e4), 0x01_00_01_93)
  }
  return next
}

/** What the picture depends on: the camera, where everything stands, and what has loaded. */
export function viewSignature(
  camera: Camera,
  objects: Iterable<Object3D>,
  extra: readonly number[],
): number {
  let hash = hashNumbers(0x81_1c_9d_c5 | 0, camera.matrixWorld.elements)
  hash = hashNumbers(hash, camera.projectionMatrixInverse.elements.slice(0, 6))
  for (const object of objects) {
    if (object.visible) hash = hashNumbers(hash, object.matrixWorld.elements)
  }
  return hashNumbers(hash, extra)
}

/** One effect, averaged over the passes by blending each into the same target at 1/n. */
class Average {
  readonly target = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private readonly weight = uniform(1)
  private readonly material = new NodeMaterial()
  private readonly quad = new QuadMesh(this.material)

  constructor(name: string, rgb: N) {
    this.quad.name = name
    this.material.transparent = true
    this.material.depthTest = false
    this.material.depthWrite = false
    this.material.blending = CustomBlending
    this.material.blendSrc = SrcAlphaFactor
    this.material.blendDst = OneMinusSrcAlphaFactor
    this.material.fragmentNode = vec4(rgb, this.weight) as N
  }

  render(renderer: WebGPURenderer, width: number, height: number, pass: number) {
    this.target.setSize(width, height)
    this.weight.value = 1 / (pass + 1)
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
  }

  dispose() {
    this.target.dispose()
    this.material.dispose()
  }
}

/**
 * Bounced light and reflections for the live view, worked out only while it holds still.
 *
 * Both are screen-space effects read from the scene pass that has just been drawn, so nothing is
 * traced and nothing runs while the person moves the camera or an object: the view then costs
 * what it did before. Once still, `STILL_LIGHT_PASSES` light passes are averaged and the result
 * is kept, so a resting view costs nothing more either.
 */
export class StillLight {
  readonly clock = new StillLightClock()
  private readonly strengthUniform = uniform(0)
  private readonly gi: N
  private readonly reflections: N
  private readonly bounceAverage: Average
  private readonly reflectionAverage: Average
  private readonly contactAverage: Average

  constructor(
    private readonly inputs: {
      camera: Camera
      color: Texture
      depth: Texture
      normal: Texture
      diffuse: Texture
      lighting: Texture
      /** Strength of the contact shadows: lower where the tier already draws ambient occlusion. */
      contact: number
      /** Size of the light buffers against the picture. */
      scale: number
    },
  ) {
    const { camera } = inputs
    const color = texture(inputs.color) as N
    const depth = texture(inputs.depth) as N
    const packedNormal = texture(inputs.normal) as N
    const normal = sample((uv: N) => unpackRGBToNormal(packedNormal.sample(uv))) as N
    const surface = texture(inputs.lighting).b as N

    this.gi = ssgi(color, depth, normal, camera as never)
    this.gi.sliceCount.value = 2
    this.gi.stepCount.value = 8
    this.gi.radius.value = 8
    this.gi.expFactor.value = 1.5
    this.gi.thickness.value = 0.5
    this.gi.backfaceLighting.value = 0.3
    this.gi.aoIntensity.value = 1.5
    this.gi.giIntensity.value = 2.5
    this.gi.resolutionScale = inputs.scale
    this.gi.useTemporalFiltering = true
    const smooth = denoise(this.gi.getGINode(), depth, normal, camera) as N
    smooth.radius.value = 6
    this.bounceAverage = new Average('Still light [ Bounce ]', smooth.rgb)
    // The same pass measures how closed in each point is: the shadow where furniture meets the floor.
    const occlusion = this.gi.getAONode() as N
    const contact = denoise(
      vec4(occlusion.r, occlusion.r, occlusion.r, 1),
      depth,
      normal,
      camera,
    ) as N
    contact.radius.value = 6
    this.contactAverage = new Average('Still light [ Contact ]', vec3(contact.r))

    this.reflections = ssr(color, depth, normal, {
      camera,
      // The material weight is applied in `addTo`, with the surface's own colour and roughness.
      metalnessNode: uniform(1) as N,
      roughnessNode: roughnessOf(surface),
      reflectNonMetals: true,
    } as never)
    this.reflections.maxDistance.value = 6
    this.reflections.thickness.value = 0.15
    this.reflections.quality.value = 0.6
    this.reflections.maxLuminance.value = 4
    this.reflections.resolutionScale = inputs.scale
    this.reflectionAverage = new Average(
      'Still light [ Reflections ]',
      this.reflections.getTextureNode().rgb,
    )
  }

  /** `rgb` (the lit scene) with the still light added. */
  addTo(rgb: N): N {
    const surface = texture(this.inputs.lighting) as N
    const diffuse = texture(this.inputs.diffuse).rgb as N
    const metal = metalnessOf(surface.b)
    const gloss = roughnessOf(surface.b).oneMinus().clamp()
    const bounce = (texture(this.bounceAverage.target.texture).sample(screenUV) as N).rgb
      .mul(diffuse)
      .mul(metal.oneMinus())
    const reflection = (texture(this.reflectionAverage.target.texture).sample(screenUV) as N).rgb
      .mul(mix(vec3(REFLECT), diffuse, metal))
      .mul(gloss.mul(gloss))
      .mul(smoothstep(0.01, 0.02, surface.b))
    const contact = (texture(this.contactAverage.target.texture).sample(screenUV) as N).r
    const amount = surface.r.mul(this.strengthUniform)
    const grounded = rgb.mul(mix(1, contact, amount.mul(this.inputs.contact)))
    return grounded.add(bounce.add(reflection).mul(amount))
  }

  /** Before the frame is drawn: how much of the light shows in it. */
  prepare(signature: number, now: number) {
    this.clock.observe(signature, now)
    this.strengthUniform.value = this.clock.strength(now)
  }

  /** After the frame is drawn, from its buffers. Returns whether another frame is wanted. */
  update(renderer: WebGPURenderer, now: number): boolean {
    if (this.clock.due(now)) {
      const { scale } = this.inputs
      renderer.getDrawingBufferSize(drawingSize)
      const width = Math.max(1, Math.round(drawingSize.x * scale))
      const height = Math.max(1, Math.round(drawingSize.y * scale))
      const target = renderer.getRenderTarget()
      const { autoClear } = renderer
      renderer.autoClear = false
      try {
        this.bounceAverage.render(renderer, width, height, this.clock.pass)
        this.contactAverage.render(renderer, width, height, this.clock.pass)
        this.reflectionAverage.render(renderer, width, height, this.clock.pass)
      } finally {
        renderer.autoClear = autoClear
        renderer.setRenderTarget(target)
      }
      this.clock.advance(now)
    }
    return this.clock.busy(now)
  }

  dispose() {
    this.gi.dispose()
    this.reflections.dispose()
    this.bounceAverage.dispose()
    this.reflectionAverage.dispose()
    this.contactAverage.dispose()
  }
}

/** Roughness and metalness share one 8-bit channel: the upper half holds the metals. */
export function packSurface(roughness: N, metalness: N): N {
  return roughness.clamp().mul(0.498).add(metalness.greaterThan(0.5).select(0.502, 0))
}
function metalnessOf(packed: N): N {
  return packed.greaterThan(0.5).select(1, 0)
}
function roughnessOf(packed: N): N {
  return packed.sub(metalnessOf(packed).mul(0.502)).div(0.498).clamp()
}
