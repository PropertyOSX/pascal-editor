import { sceneRegistry } from '@pascal-app/core'
import type { Material, Mesh, Object3D, PerspectiveCamera } from 'three'
import { liveView } from './live-view'

// What a customer's room is made of; ceilings stay out so the sky lights the room from above.
const ROOM_KINDS = ['wall', 'slab', 'item', 'door', 'window', 'stair'] as const
const MAX_LONG_EDGE = 1600
/** Passes drawn before the denoiser cleans the picture; it only runs once drawing stops. */
export const PHOTO_PASSES = 32
const MOVE_SETTLE_MS = 300
const SKY_BLUR = 0.35
const FRAME_BUDGET = 600_000
const DENOISER_WEIGHTS_URL = '/oidn/rt_hdr_alb_nrm_small.tza'
const ENVIRONMENT_URL = '/hdri/photo_studio_loft_hall_1k.hdr'

type TracedMaterial = Material & {
  isMeshStandardMaterial?: boolean
  isMeshPhysicalMaterial?: boolean
  isMeshStandardNodeMaterial?: boolean
  isMeshPhysicalNodeMaterial?: boolean
  color?: { getHex(): number }
}

export type PhotoProgress = { stage: string; samples: number | null }

export type PhotoRender = { dispose(): void }

export function photoRenderSupported() {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

function visibleThroughParents(object: Object3D) {
  for (let node: Object3D | null = object; node; node = node.parent) if (!node.visible) return false
  return true
}

/** The room's meshes as they look in the live view right now (cut walls stay cut). */
function liveRoomMeshes(): Mesh[] {
  const meshes: Mesh[] = []
  for (const kind of ROOM_KINDS) {
    for (const id of sceneRegistry.byType[kind] ?? []) {
      sceneRegistry.nodes.get(id)?.traverse((child) => {
        const mesh = child as Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean }
        if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh) return
        if (!mesh.layers.isEnabled(0) || !visibleThroughParents(mesh)) return
        meshes.push(mesh)
      })
    }
  }
  return meshes
}

const signature = (meshes: Mesh[]) =>
  meshes
    .map((mesh) => mesh.uuid)
    .sort()
    .join()

/**
 * Starts a progressive path-traced picture of the room on `canvas`, following the live camera.
 * It draws on its own WebGPU renderer, so the editor's view is untouched. Throws when the device
 * cannot do it; the caller keeps the ordinary high-resolution picture then.
 */
export async function startPhotoRender({
  canvas,
  width,
  height,
  onProgress,
  onError,
}: {
  canvas: HTMLCanvasElement
  width: number
  height: number
  onProgress: (progress: PhotoProgress) => void
  onError: (error: Error) => void
}): Promise<PhotoRender> {
  if (!photoRenderSupported()) throw new Error('This device cannot draw the photo view.')
  const live = liveView.camera as PerspectiveCamera | null
  if (!live?.isPerspectiveCamera) throw new Error('The 3D view is not ready yet.')

  const [three, { WebGPUPathTracer, BlurredEnvMapGenerator, OIDNDenoiser }, { HDRLoader }, { initUNetFromURL }] = await Promise.all([
    import('three/webgpu'),
    import('three-gpu-pathtracer/webgpu'),
    import('three/examples/jsm/loaders/HDRLoader.js'),
    import('oidn-webgpu'),
  ])

  const scale = Math.min(1, MAX_LONG_EDGE / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))

  const renderer = new three.WebGPURenderer({ canvas, antialias: false })
  await renderer.init()
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    renderer.dispose()
    throw new Error('This device cannot draw the photo view.')
  }
  renderer.toneMapping = three.ACESFilmicToneMapping

  const environment = await new HDRLoader().loadAsync(ENVIRONMENT_URL)
  environment.mapping = three.EquirectangularReflectionMapping
  // A softened sky has no small bright spots, so the picture settles in far fewer passes.
  const blurrer = new BlurredEnvMapGenerator(renderer)
  const softSky = await blurrer.generate(environment, SKY_BLUR)
  blurrer.dispose()
  environment.dispose()

  const camera = new three.PerspectiveCamera(live.fov, canvas.width / canvas.height, 0.05, 1000)
  const followLiveCamera = () => {
    live.updateMatrixWorld()
    camera.matrixWorld.copy(live.matrixWorld)
    camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale)
    camera.fov = live.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
  }
  followLiveCamera()

  const sun = new three.DirectionalLight('#fff2dd', 2.5)
  sun.position.set(4, 8, 3)

  const buildScene = (meshes: Mesh[]) => {
    const scene = new three.Scene()
    scene.environment = softSky
    scene.background = new three.Color('#e8e5e0')
    for (const source of meshes) {
      source.updateWorldMatrix(true, false)
      const material = source.material as TracedMaterial | TracedMaterial[]
      const traceable = (m: TracedMaterial) =>
        m.isMeshStandardMaterial ||
        m.isMeshPhysicalMaterial ||
        m.isMeshStandardNodeMaterial ||
        m.isMeshPhysicalNodeMaterial
      // A surface the tracer cannot read still shows as plain colour rather than vanishing.
      const plain = (m: TracedMaterial) =>
        traceable(m)
          ? m
          : new three.MeshStandardMaterial({ color: m.color?.getHex() ?? 0xcccccc, roughness: 0.8 })
      const proxy = new three.Mesh(
        source.geometry,
        Array.isArray(material) ? material.map(plain) : plain(material),
      )
      proxy.matrixAutoUpdate = false
      proxy.matrix.copy(source.matrixWorld)
      proxy.matrixWorld.copy(source.matrixWorld)
      scene.add(proxy)
    }
    scene.add(sun)
    return scene
  }

  const opening = liveRoomMeshes()
  let shown = signature(opening)
  const tracer = new WebGPUPathTracer(renderer)
  tracer.maxBounces = 6
  tracer.frameBudget = FRAME_BUDGET
  tracer.maxSamples = PHOTO_PASSES
  tracer.addEventListener('progress', (event) => {
    onProgress({ stage: event.stage, samples: event.samples?.avg ?? null })
  })
  // The denoiser is a nicety: without it the picture still settles, only grainier.
  try {
    tracer.setDenoiser(new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: DENOISER_WEIGHTS_URL }))
  } catch {}
  await tracer.setScene(buildScene(opening), camera)

  let stopped = false
  let frame = 0
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let lastPose = live.matrixWorld.clone()
  let rebuilding = false

  const rebuildIfWallsChanged = async () => {
    if (stopped || rebuilding) return
    const next = liveRoomMeshes()
    if (signature(next) === shown) return
    rebuilding = true
    try {
      shown = signature(next)
      await tracer.setScene(buildScene(next), camera)
    } catch (caught) {
      onError(caught instanceof Error ? caught : new Error('The photo view stopped.'))
    } finally {
      rebuilding = false
    }
  }

  const tick = () => {
    if (stopped) return
    frame = requestAnimationFrame(tick)
    try {
      live.updateMatrixWorld()
      if (!live.matrixWorld.equals(lastPose)) {
        lastPose = live.matrixWorld.clone()
        followLiveCamera()
        tracer.updateCamera()
        // Cutaway walls change with the view; look again once the camera stops.
        if (settleTimer) clearTimeout(settleTimer)
        settleTimer = setTimeout(() => void rebuildIfWallsChanged(), MOVE_SETTLE_MS)
      }
      tracer.renderSample()
    } catch (caught) {
      stopped = true
      onError(caught instanceof Error ? caught : new Error('The photo view stopped.'))
    }
  }
  frame = requestAnimationFrame(tick)

  return {
    dispose() {
      stopped = true
      cancelAnimationFrame(frame)
      if (settleTimer) clearTimeout(settleTimer)
      tracer.dispose()
      softSky.dispose()
      renderer.dispose()
    },
  }
}
