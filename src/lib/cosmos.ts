/** Pure layout + colour maths for the cosmic view. */
import type { ChildView, FileCategory, FileEntry, Lens, NodeSummary } from "./types";

export const MAX_PLANETS = 40;
export const MAX_MOONS = 12;
export const STAR_RADIUS = 3;
export const MIN_RADIUS = 0.28;
export const MAX_RADIUS = 3.0;
export const GB = 1e9;

/** Area-proportional radius: r ∝ sqrt(bytes), clamped for visibility. */
export function sqrtRadius(bytes: number, maxBytes: number, min = MIN_RADIUS, max = MAX_RADIUS): number {
  if (maxBytes <= 0 || bytes <= 0) return min;
  return Math.min(max, Math.max(min, max * Math.sqrt(bytes / maxBytes)));
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// ---------- Keplerian orbits ----------

/** Deterministic 0..1 hash of a string (FNV-1a + avalanche). */
export function hash01(s: string, salt = 0): number {
  let h = (2166136261 ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Gravitational constant of the toy system: mean motion n = K · a^-1.5 (Kepler III). */
export const KEPLER_K = 2.4;
const DEG = Math.PI / 180;

/** Classical orbital elements (angles in radians, a in scene units). */
export interface Orbit {
  a: number;
  e: number;
  inc: number;
  /** Longitude of the ascending node (Ω). */
  node: number;
  /** Argument of periapsis (ω). */
  peri: number;
  /** Mean anomaly at t = 0. */
  m0: number;
  /** Mean motion (rad / orbital-clock second). */
  n: number;
}

export function makeOrbit(key: string, a: number, eMin = 0.02, eMax = 0.11, incDeg = 5): Orbit {
  return {
    a,
    e: eMin + hash01(key, 1) * (eMax - eMin),
    inc: (hash01(key, 2) * 2 - 1) * incDeg * DEG,
    node: hash01(key, 3) * Math.PI * 2,
    peri: hash01(key, 4) * Math.PI * 2,
    m0: hash01(key, 5) * Math.PI * 2,
    n: KEPLER_K / Math.pow(a, 1.5),
  };
}

/** Solve Kepler's equation M = E − e·sin E (Newton, converges in ~3 steps for e < 0.2). */
export function eccentricAnomaly(M: number, e: number): number {
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 4; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  return E;
}

export interface Vec3Like {
  set(x: number, y: number, z: number): unknown;
}

/** Position on the orbit at eccentric anomaly E (world frame, y up, star at origin focus). */
export function orbitPointAt(o: Orbit, E: number, out: Vec3Like): void {
  const b = o.a * Math.sqrt(1 - o.e * o.e);
  const xp = o.a * (Math.cos(E) - o.e);
  const yp = b * Math.sin(E);
  const cw = Math.cos(o.peri), sw = Math.sin(o.peri);
  const x1 = xp * cw - yp * sw;
  const z1 = xp * sw + yp * cw;
  const ci = Math.cos(o.inc), si = Math.sin(o.inc);
  const y2 = z1 * si;
  const z2 = z1 * ci;
  const cn = Math.cos(o.node), sn = Math.sin(o.node);
  out.set(x1 * cn + z2 * sn, y2, -x1 * sn + z2 * cn);
}

/** Advance along the orbit; returns the eccentric anomaly normalised to 0..1 (for orbit-wake shading). */
export function keplerPosition(o: Orbit, t: number, out: Vec3Like): number {
  const M = o.m0 + o.n * t;
  const E = eccentricAnomaly(M, o.e);
  orbitPointAt(o, E, out);
  const f = E / (Math.PI * 2);
  return f - Math.floor(f);
}

/** Sidereal period in orbital-clock seconds. */
export const orbitalPeriod = (o: Orbit) => (Math.PI * 2) / o.n;

export interface PlanetLayout {
  child: ChildView;
  radius: number;
  orbit: Orbit;
  /** Axial tilt (rad) and spin rate. */
  tilt: number;
  spin: number;
}

export interface ClusterInfo {
  count: number;
  bytes: number;
  radius: number;
  orbit: Orbit;
}

export function layoutPlanets(children: ChildView[]): { planets: PlanetLayout[]; cluster: ClusterInfo | null } {
  const shown = children.slice(0, MAX_PLANETS);
  const rest = children.slice(MAX_PLANETS);
  const maxBytes = children[0]?.physical_bytes ?? 1;
  let a = STAR_RADIUS + 4.4;
  let prev = 0;
  const planets = shown.map((child, i) => {
    const radius = sqrtRadius(child.physical_bytes, maxBytes);
    // Spacing leaves room for the eccentric excursions (≈ a·e) of neighbours.
    a += i === 0 ? radius : (prev * 0.6 + radius * 0.6 + 0.85) * (1 + 0.06 * Math.min(a / 10, 3));
    prev = radius;
    const key = `${child.name}#${child.id}`;
    return {
      child,
      radius,
      orbit: makeOrbit(key, a),
      tilt: (hash01(key, 6) * 2 - 1) * 28 * DEG,
      spin: 0.08 + hash01(key, 7) * 0.22,
    };
  });
  let cluster: ClusterInfo | null = null;
  if (rest.length > 0) {
    const bytes = rest.reduce((s, c) => s + c.physical_bytes, 0);
    const radius = sqrtRadius(bytes, maxBytes);
    cluster = { count: rest.length, bytes, radius, orbit: makeOrbit("cluster", a + prev + radius + 3.2, 0.01, 0.04, 2) };
  }
  return { planets, cluster };
}

/** Outer extent of the system (for camera framing). */
export function systemExtent(planets: PlanetLayout[], cluster: ClusterInfo | null): number {
  let r = STAR_RADIUS * 4;
  for (const p of planets) r = Math.max(r, p.orbit.a * (1 + p.orbit.e) + p.radius);
  if (cluster) r = Math.max(r, cluster.orbit.a * (1 + cluster.orbit.e) + cluster.radius);
  return r;
}

export function moonLayout(moons: NodeSummary[], planetRadius: number) {
  const max = moons[0]?.physical_bytes ?? 1;
  return moons.slice(0, MAX_MOONS).map((m, i) => ({
    moon: m,
    radius: sqrtRadius(m.physical_bytes, max, 0.07, Math.max(0.12, planetRadius * 0.32)),
    orbit: planetRadius * 1.7 + 0.45 + i * 0.32,
    phase: i * GOLDEN * 3,
    tilt: (i % 3) * 0.35 - 0.35,
    speed: 1.4 / Math.pow(1 + i * 0.35, 1.5),
  }));
}

export interface AsteroidLayout {
  file: FileEntry;
  radius: number;
  orbit: Orbit;
  /** Triaxial proportions and tumble axis/rate. */
  shape: [number, number, number];
  axis: [number, number, number];
  tumble: number;
}

export function beltLayout(files: FileEntry[], innerOrbit: number): AsteroidLayout[] {
  const max = files[0]?.physical_bytes ?? 1;
  return files.map((f, i) => {
    const key = `${f.name}@${i}`;
    const ax = [hash01(key, 11) * 2 - 1, hash01(key, 12) * 2 - 1, hash01(key, 13) * 2 - 1];
    const len = Math.hypot(ax[0], ax[1], ax[2]) || 1;
    return {
      file: f,
      radius: sqrtRadius(f.physical_bytes, max, 0.09, 0.42),
      orbit: makeOrbit(key, innerOrbit + hash01(key, 14) * 1.3, 0.0, 0.05, 3),
      shape: [1, 0.62 + hash01(key, 15) * 0.3, 0.48 + hash01(key, 16) * 0.32],
      axis: [ax[0] / len, ax[1] / len, ax[2] / len],
      tumble: 0.25 + hash01(key, 17) * 0.9,
    };
  });
}

// ---------- colour lenses ----------

const SIZE_STOPS = ["#5eead4", "#38bdf8", "#818cf8", "#c084fc"];

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => [(s >> 16) & 255, (s >> 8) & 255, s & 255];
  const [ar, ag, ab] = ch(pa);
  const [br, bg, bb] = ch(pb);
  const m = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `#${((1 << 24) | (m(ar, br) << 16) | (m(ag, bg) << 8) | m(ab, bb)).toString(16).slice(1)}`;
}

/** Size lens: luminous cool palette by footprint; >1 GB amber, >10 GB crimson. */
export function sizeColor(bytes: number, maxBytes: number): string {
  if (bytes >= 10 * GB) return "#ff3b5c";
  if (bytes >= GB) return "#ffb020";
  const t = Math.min(1, Math.sqrt(bytes / Math.max(1, Math.min(maxBytes, GB))));
  const seg = Math.min(SIZE_STOPS.length - 2, Math.floor(t * (SIZE_STOPS.length - 1)));
  const local = t * (SIZE_STOPS.length - 1) - seg;
  return mix(SIZE_STOPS[seg], SIZE_STOPS[seg + 1], local);
}

export function isHot(bytes: number): boolean {
  return bytes >= GB;
}

/** Age lens: blue/white < 7 days, gold < 6 months, deep red > 1 year. */
export function ageColor(lastModified: number, now = Date.now() / 1000): string {
  const days = (now - lastModified) / 86400;
  if (days < 7) return "#dbeafe";
  if (days < 182) return mix("#93c5fd", "#fbbf24", Math.min(1, days / 182));
  if (days < 365) return mix("#fbbf24", "#b91c1c", (days - 182) / 183);
  return "#8b0f1f";
}

export const CATEGORY_COLORS: Record<FileCategory, string> = {
  code: "#22d3a6",
  media: "#f59e0b",
  image: "#3b82f6",
  archive: "#a8a29e",
  document: "#e9d5a1",
  other: "#94a3b8",
};

export const CATEGORY_LABELS: Record<FileCategory, string> = {
  code: "Code grid",
  media: "Media gas giant",
  image: "Image ocean / forest",
  archive: "Archive rocky",
  document: "Document dunes",
  other: "Other",
};

export const BIOME_INDEX: Record<FileCategory, number> = {
  code: 0,
  media: 1,
  image: 2,
  archive: 3,
  document: 4,
  other: 5,
};

export function colorFor(lens: Lens, n: { physical_bytes: number; last_modified: number; dominant_category: FileCategory }, maxBytes: number): string {
  if (lens === "age") return ageColor(n.last_modified);
  if (lens === "type") return CATEGORY_COLORS[n.dominant_category];
  return sizeColor(n.physical_bytes, maxBytes);
}
