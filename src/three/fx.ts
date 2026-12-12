import * as THREE from "three";

/**
 * Mutable per-frame state shared by scene components (kept outside React so
 * animation never triggers re-renders).
 */
export const orbitClock = {
  /** Integrated orbital time. */
  t: 0,
  /** Current time scale (damped toward 1, 0.04 while hovering, 0 when paused). */
  scale: 1,
};

/** Warp effect intensity 0..1 and accumulated streak travel. */
export const warpFx = { intensity: 0, travel: 0 };

/** Live world positions of planets (by node id) for warp targeting and the inspector. */
export const planetPositions = new Map<number, THREE.Vector3>();

/** Radii of the planets currently in the scene (for warp stand-off distance). */
export const planetRadii = new Map<number, number>();
