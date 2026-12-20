import type { PhotoPose } from './photo-render'

// The 3D canvas registers how to export the room and read its camera; the Curtain calls them.
export type PhotoExporter = {
  exportRoom: () => Promise<ArrayBuffer>
  pose: () => PhotoPose
}

let current: PhotoExporter | null = null

export const photoExporter = {
  get: () => current,
  set(next: PhotoExporter | null) {
    current = next
  },
}
