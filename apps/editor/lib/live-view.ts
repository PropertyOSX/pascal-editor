import type { Camera } from 'three'

// The 3D canvas is its own React tree, so the toolbar's Curtain cannot read its camera;
// a bridge inside the canvas sets this.
export const liveView: { camera: Camera | null } = { camera: null }
