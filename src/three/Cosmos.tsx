import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useStore } from "../lib/store";
import {
  BIOME_INDEX,
  GB,
  STAR_RADIUS,
  beltLayout,
  colorFor,
  isHot,
  keplerPosition,
  layoutPlanets,
  moonLayout,
  orbitPointAt,
  systemExtent,
  type ClusterInfo,
  type Orbit,
  type PlanetLayout,
} from "../lib/cosmos";
import { formatBytes } from "../lib/format";
import type { FileEntry, NodeView } from "../lib/types";
import { Label3D, LabelProjector } from "./labels";
import { Skybox, Starfield, WarpStreaks } from "./environment";
import { Sun } from "./sun";
import {
  createAtmosphereMaterial,
  createOrbitMaterial,
  createReticleMaterial,
  createRingMaterial,
  createSurfaceMaterial,
} from "./materials";
import { orbitClock, planetPositions, planetRadii, warpFx } from "./fx";

const damp = THREE.MathUtils.damp;
const ORIGIN = new THREE.Vector3();

function dampVec(v: THREE.Vector3, to: THREE.Vector3, lambda: number, dt: number) {
  v.set(damp(v.x, to.x, lambda, dt), damp(v.y, to.y, lambda, dt), damp(v.z, to.z, lambda, dt));
}

/** Orbital clock with smart hover damping (→ 0.04) and Space-to-pause (→ 0). */
function OrbitClock() {
  useFrame((_, rawDt) => {
    const s = useStore.getState();
    const dt = Math.min(rawDt, 0.05);
    const target = s.paused ? 0 : s.hoveredId !== null || s.hoveredFile !== null ? 0.04 : 1;
    orbitClock.scale = damp(orbitClock.scale, target, target < orbitClock.scale ? 7 : 2.2, dt);
    orbitClock.t += dt * orbitClock.scale;
  });
  return null;
}

/** Ellipse geometry with a 0..1 eccentric-anomaly attribute for the comet-wake shader. */
function orbitGeometry(o: Orbit, segments = 320): THREE.BufferGeometry {
  const pos = new Float32Array((segments + 1) * 3);
  const t = new Float32Array(segments + 1);
  const v = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    orbitPointAt(o, f * Math.PI * 2, v);
    pos.set([v.x, v.y, v.z], i * 3);
    t[i] = f;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aT", new THREE.BufferAttribute(t, 1));
  return g;
}

function OrbitLine({ orbit, material }: { orbit: Orbit; material: THREE.ShaderMaterial }) {
  const line = useMemo(() => new THREE.Line(orbitGeometry(orbit), material), [orbit, material]);
  useEffect(() => () => line.geometry.dispose(), [line]);
  return <primitive object={line} raycast={() => null} />;
}

function useDispose<T extends { dispose: () => void }>(obj: T): T {
  useEffect(() => () => obj.dispose(), [obj]);
  return obj;
}

function PlanetSystem({ p, maxBytes, index, total }: { p: PlanetLayout; maxBytes: number; index: number; total: number }) {
  const move = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Mesh>(null);
  const reticle = useRef<THREE.Mesh>(null);
  const lens = useStore((s) => s.lens);
  const high = useStore((s) => s.quality === "high");
  const hovered = useStore((s) => s.hoveredId === p.child.id);
  const selected = useStore((s) => s.selectedId === p.child.id);
  const setHovered = useStore((s) => s.setHovered);
  const setSelected = useStore((s) => s.setSelected);
  const requestWarp = useStore((s) => s.requestWarp);
  const warping = useStore((s) => s.warp !== null);

  const color = colorFor(lens, p.child, maxBytes);
  const biome = lens === "type" ? BIOME_INDEX[p.child.dominant_category] : -1;
  const hot = lens === "size" && isHot(p.child.physical_bytes) ? (p.child.physical_bytes >= 10 * GB ? 1 : 0.5) : 0;
  const ringed = lens === "type" && p.child.dominant_category === "media" && p.child.physical_bytes >= 10 * GB;
  const ringInner = p.radius * 1.38;
  const ringOuter = p.radius * 2.35;

  const surface = useDispose(
    useMemo(
      () => createSurfaceMaterial({ color, radius: p.radius, biome, seed: (p.child.id % 97) / 97, hot, high }),
      // Colour/biome are pushed as uniforms below; recompile only for quality.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [high, p.radius, p.child.id],
    ),
  );
  const atmosphere = useDispose(useMemo(() => createAtmosphereMaterial(color, high ? 1 : 0.8), [color, high]));
  const ring = useDispose(useMemo(() => createRingMaterial(color, ringInner, ringOuter, p.radius), [color, ringInner, ringOuter, p.radius]));
  const orbitMat = useDispose(useMemo(() => createOrbitMaterial(), []));
  const reticleMat = useDispose(useMemo(() => createReticleMaterial(), []));

  useEffect(() => {
    const u = surface.uniforms;
    (u.uColor.value as THREE.Color).set(color);
    u.uBiome.value = biome;
    u.uHot.value = hot;
    u.uHasRing.value = ringed ? 1 : 0;
    (u.uRingNormal.value as THREE.Vector3).set(-Math.sin(p.tilt), Math.cos(p.tilt), 0);
    (u.uRingRange.value as THREE.Vector2).set(ringInner, ringOuter);
  }, [surface, color, biome, hot, ringed, p.tilt, ringInner, ringOuter]);

  useEffect(() => {
    planetRadii.set(p.child.id, p.radius);
    return () => {
      planetPositions.delete(p.child.id);
      planetRadii.delete(p.child.id);
    };
  }, [p.child.id, p.radius]);

  useFrame(({ clock }, dt) => {
    if (!move.current) return;
    const head = keplerPosition(p.orbit, orbitClock.t, move.current.position);
    let v = planetPositions.get(p.child.id);
    if (!v) planetPositions.set(p.child.id, (v = new THREE.Vector3()));
    v.copy(move.current.position);
    if (spin.current) spin.current.rotation.y += dt * p.spin * Math.max(orbitClock.scale, 0.15);
    const u = orbitMat.uniforms;
    u.uHead.value = head;
    u.uBoost.value = damp(u.uBoost.value, selected ? 0.45 : hovered ? 0.3 : 0, 8, dt);
    u.uBase.value = damp(u.uBase.value, selected ? 0.12 : hovered ? 0.08 : 0.03, 8, dt);
    surface.uniforms.uTime.value = clock.elapsedTime;
    surface.uniforms.uHighlight.value = damp(surface.uniforms.uHighlight.value, hovered || selected ? 1 : 0, 10, dt);
    reticleMat.uniforms.uTime.value = clock.elapsedTime;
    if (reticle.current) {
      const target = selected || hovered ? 1 : 0;
      const o = damp(reticleMat.uniforms.uOpacity.value, target, 12, dt);
      reticleMat.uniforms.uOpacity.value = o;
      reticleMat.uniforms.uSize.value = (p.radius * (ringed ? 2.6 : 1.75) + 0.35) * (1.25 - 0.25 * o);
      (reticleMat.uniforms.uColor.value as THREE.Color).set(selected ? "#7dd3fc" : "#e2e8f0");
      reticle.current.visible = o > 0.01;
    }
  });

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(p.child.id);
    document.body.style.cursor = "pointer";
  };
  const onOut = () => {
    if (useStore.getState().hoveredId === p.child.id) setHovered(null);
    document.body.style.cursor = "";
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    setSelected(selected ? null : p.child.id);
  };
  const onDouble = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (warping || (p.child.child_count === 0 && p.child.file_count === 0)) return;
    const pos = planetPositions.get(p.child.id);
    requestWarp({ toId: p.child.id, from: pos ? [pos.x, pos.y, pos.z] : null });
  };

  const showLabel = hovered || selected || index < Math.min(8, total);
  const segs = high ? 64 : 32;

  return (
    <>
      <OrbitLine orbit={p.orbit} material={orbitMat} />
      <group ref={move}>
        <group rotation={[0, 0, p.tilt]}>
          <mesh ref={spin} material={surface} raycast={() => null}>
            <sphereGeometry args={[p.radius, segs, segs]} />
          </mesh>
          <mesh material={atmosphere} raycast={() => null} renderOrder={1}>
            <sphereGeometry args={[p.radius * 1.045, segs, segs]} />
          </mesh>
          {ringed && (
            <mesh material={ring} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={1}>
              <ringGeometry args={[ringInner, ringOuter, 160, 1]} />
            </mesh>
          )}
        </group>
        {/* Generous invisible hit proxy so small worlds are easy to click. */}
        <mesh onPointerOver={onOver} onPointerOut={onOut} onClick={onClick} onDoubleClick={onDouble}>
          <sphereGeometry args={[Math.max(p.radius * 1.25, 0.6), 12, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        <mesh ref={reticle} material={reticleMat} raycast={() => null} frustumCulled={false} renderOrder={5} visible={false}>
          <planeGeometry args={[2, 2]} />
        </mesh>
        {showLabel && (
          <Label3D
            k={`p${p.child.id}`}
            y={p.radius * (ringed ? 1.5 : 1) + 0.6}
            title={p.child.name}
            sub={formatBytes(p.child.physical_bytes)}
            accent={hovered || selected}
          />
        )}
        {(hovered || selected) && <Moons p={p} />}
      </group>
    </>
  );
}

function Moons({ p }: { p: PlanetLayout }) {
  const lens = useStore((s) => s.lens);
  const requestWarp = useStore((s) => s.requestWarp);
  const moons = useMemo(() => moonLayout(p.child.moons, p.radius), [p]);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const max = p.child.moons[0]?.physical_bytes ?? 1;
  useFrame(({ clock }) => {
    moons.forEach((m, i) => {
      const mesh = refs.current[i];
      if (!mesh) return;
      const a = m.phase + clock.elapsedTime * m.speed * 0.5;
      mesh.position.set(Math.cos(a) * m.orbit, Math.sin(a) * m.orbit * m.tilt, Math.sin(a) * m.orbit);
    });
  });
  return (
    <group>
      {moons.map((m, i) => {
        const c = new THREE.Color(colorFor(lens, m.moon, max)).lerp(new THREE.Color("#8d8a86"), 0.45);
        return (
          <mesh
            key={m.moon.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              requestWarp({ toId: m.moon.id, from: null });
            }}
          >
            <sphereGeometry args={[m.radius, 20, 20]} />
            <meshStandardMaterial color={c} roughness={0.92} metalness={0.05} />
          </mesh>
        );
      })}
    </group>
  );
}

function ClusterPlanet({ c }: { c: ClusterInfo }) {
  const group = useRef<THREE.Group>(null);
  const set = useStore((s) => s.set);
  const orbitMat = useDispose(useMemo(() => createOrbitMaterial("#a5f3fc"), []));
  const atmo = useDispose(useMemo(() => createAtmosphereMaterial("#7dd3fc", 0.9), []));
  useEffect(() => {
    orbitMat.uniforms.uBase.value = 0.07;
  }, [orbitMat]);
  useFrame(() => {
    if (!group.current) return;
    orbitMat.uniforms.uHead.value = keplerPosition(c.orbit, orbitClock.t, group.current.position);
  });
  return (
    <>
      <OrbitLine orbit={c.orbit} material={orbitMat} />
      <group ref={group}>
        <mesh
          onClick={(e) => {
            e.stopPropagation();
            set({ drawerOpen: true, drawerFilter: "cluster" });
          }}
          onPointerOver={() => (document.body.style.cursor = "pointer")}
          onPointerOut={() => (document.body.style.cursor = "")}
        >
          <sphereGeometry args={[c.radius, 32, 32]} />
          <meshStandardMaterial color="#1e293b" emissive="#334155" emissiveIntensity={0.4} transparent opacity={0.6} roughness={1} />
        </mesh>
        <mesh material={atmo} raycast={() => null}>
          <sphereGeometry args={[c.radius * 1.08, 32, 32]} />
        </mesh>
        <Label3D k="cluster" y={c.radius + 0.7} title={`+${c.count} smaller folders`} sub={`${formatBytes(c.bytes)} · click to list`} />
      </group>
    </>
  );
}

/** Faceted, procedurally displaced rock shared by every asteroid instance. */
function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const n = (x: number, y: number, z: number) =>
    Math.sin(x * 1.7 + y * 2.3 + 0.4) * Math.sin(y * 1.3 + z * 2.9 + 1.1) * Math.sin(z * 1.9 + x * 0.7 + 2.3);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = 1 + n(v.x * 1.8, v.y * 1.8, v.z * 1.8) * 0.32 + n(v.x * 4.3 + 5, v.y * 4.3, v.z * 4.3) * 0.11;
    v.multiplyScalar(d);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Top files (>1 MB) as ONE InstancedMesh: deterministic triaxial rocks that
 * tumble on Keplerian orbits. Picking is an analytic ray–sphere test.
 */
function AsteroidBelt({ files, innerOrbit }: { files: FileEntry[]; innerOrbit: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const anchor = useRef<THREE.Group>(null);
  const lens = useStore((s) => s.lens);
  const hoveredFile = useStore((s) => s.hoveredFile);
  const selectedFile = useStore((s) => s.selectedFile);
  const { camera, gl } = useThree();
  const belt = useMemo(() => beltLayout(files, innerOrbit), [files, innerOrbit]);
  const geometry = useDispose(useMemo(() => rockGeometry(), []));
  const centers = useMemo(() => belt.map(() => new THREE.Vector3()), [belt]);
  const tmp = useMemo(() => ({ o: new THREE.Object3D(), c: new THREE.Color(), rock: new THREE.Color("#8a8178"), axis: new THREE.Vector3() }), []);
  const max = files[0]?.physical_bytes ?? 1;

  useEffect(() => {
    if (!mesh.current) return;
    belt.forEach((b, i) => {
      const name = b.file.name;
      if (name === selectedFile) tmp.c.set("#7dd3fc");
      else if (name === hoveredFile) tmp.c.set("#ffffff");
      else tmp.c.set(colorFor(lens, { ...b.file, dominant_category: b.file.category }, max)).lerp(tmp.rock, 0.5);
      mesh.current!.setColorAt(i, tmp.c);
    });
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  }, [belt, lens, hoveredFile, selectedFile, max, tmp]);

  useFrame(() => {
    if (!mesh.current) return;
    const t = orbitClock.t;
    belt.forEach((b, i) => {
      keplerPosition(b.orbit, t, centers[i]);
      const o = tmp.o;
      o.position.copy(centers[i]);
      tmp.axis.set(b.axis[0], b.axis[1], b.axis[2]);
      o.quaternion.setFromAxisAngle(tmp.axis, t * b.tumble + i);
      const s = (b.file.name === hoveredFile || b.file.name === selectedFile ? 1.45 : 1) * b.radius;
      o.scale.set(s * b.shape[0], s * b.shape[1], s * b.shape[2]);
      o.updateMatrix();
      mesh.current!.setMatrixAt(i, o.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    const h = belt.findIndex((b) => b.file.name === hoveredFile);
    if (anchor.current && h >= 0) anchor.current.position.copy(centers[h]);
  });

  useEffect(() => {
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const pick = (ev: PointerEvent | MouseEvent): string | null => {
      const r = gl.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      let best: string | null = null;
      let bestDist = Infinity;
      belt.forEach((b, i) => {
        const hitR = Math.max(b.radius * 1.5, 0.2);
        if (ray.ray.distanceSqToPoint(centers[i]) <= hitR * hitR) {
          const d = ray.ray.origin.distanceToSquared(centers[i]);
          if (d < bestDist) {
            bestDist = d;
            best = b.file.name;
          }
        }
      });
      return best;
    };
    const move = (ev: PointerEvent) => useStore.getState().setHoveredFile(pick(ev));
    const click = (ev: MouseEvent) => {
      const hit = pick(ev);
      if (hit) useStore.getState().setSelectedFile(hit);
    };
    const el = gl.domElement;
    el.addEventListener("pointermove", move);
    el.addEventListener("click", click);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("click", click);
    };
  }, [belt, centers, camera, gl]);

  const hovered = belt.findIndex((b) => b.file.name === hoveredFile);
  if (!files.length) return null;
  return (
    <group>
      <instancedMesh ref={mesh} args={[geometry, undefined, belt.length]} raycast={() => null}>
        <meshStandardMaterial roughness={0.94} metalness={0.12} flatShading />
      </instancedMesh>
      <group ref={anchor}>
        {hovered >= 0 && (
          <Label3D k="asteroid" y={belt[hovered].radius + 0.45} title={belt[hovered].file.name} sub={formatBytes(belt[hovered].file.physical_bytes)} accent />
        )}
      </group>
    </group>
  );
}

const BASE_FOV = 50;
const WARP_FOV = 64;
const WARP_IN_SECONDS = 0.9;

/**
 * Spring camera. Idle → OrbitControls (with damping) owns the camera.
 * Warp-in: target springs onto the planet, the camera accelerates toward it,
 * FOV expands 50°→64° and star streaks ramp up. On arrival in the new system
 * the camera starts close to the new star and springs back to the home pose
 * while FOV relaxes 64°→50°.
 */
function CameraRig({ extent, viewId }: { extent: number; viewId: number }) {
  const { camera, controls, scene } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: OrbitControlsImpl | null; scene: THREE.Scene };
  const warp = useStore((s) => s.warp);
  const completeWarp = useStore((s) => s.completeWarp);
  const selectedId = useStore((s) => s.selectedId);
  const homeTick = useStore((s) => s.homeTick);
  const st = useRef({ mode: "idle" as "idle" | "in" | "wait" | "out", t: 0, toId: null as number | null });
  const home = useMemo(() => new THREE.Vector3(0, extent * 0.36, extent * 0.92), [extent]);
  const tmp = useMemo(() => ({ dir: new THREE.Vector3(), want: new THREE.Vector3(), tgt: new THREE.Vector3(), delta: new THREE.Vector3() }), []);
  /** Focus/follow state for the selected planet. */
  const follow = useRef({ id: null as number | null, t: 0, has: false, last: new THREE.Vector3() });

  useEffect(() => {
    follow.current = { id: selectedId, t: 0, has: false, last: new THREE.Vector3() };
  }, [selectedId]);

  useEffect(() => {
    // Fly back to the overview (H key / home button): reuse the arrival spring without the warp jump.
    if (homeTick === 0) return;
    st.current = { mode: "out", t: 0.3, toId: null };
  }, [homeTick]);

  useEffect(() => {
    if (!warp) return;
    st.current = { mode: "in", t: 0, toId: warp.toId };
  }, [warp]);

  useEffect(() => {
    // Arrival: appear near the new star, then spring out to the home pose.
    st.current = { mode: "out", t: 0, toId: null };
    camera.position.copy(home).normalize().multiplyScalar(STAR_RADIUS * 3.4);
    controls?.target.set(0, 0, 0);
    camera.fov = WARP_FOV;
    camera.updateProjectionMatrix();
    warpFx.intensity = Math.max(warpFx.intensity, 0.6);
  }, [viewId, home, camera, controls]);

  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__dv = { camera, controls, scene, rig: st, orbitClock, warpFx, planetPositions, planetRadii, store: useStore };
  }, [camera, controls, scene]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const s = st.current;
    if (controls) controls.enabled = s.mode === "idle";
    let fovTarget = BASE_FOV;
    let warpTarget = 0;

    if (s.mode === "in") {
      s.t += dt;
      const k = Math.min(1, s.t / WARP_IN_SECONDS);
      const live = s.toId !== null ? planetPositions.get(s.toId) : undefined;
      const tgt = tmp.tgt.copy(live ?? ORIGIN);
      const stand = live ? 0.9 + (planetRadii.get(s.toId!) ?? 1) * 1.6 : STAR_RADIUS * 1.25;
      if (controls) dampVec(controls.target, tgt, 10, dt);
      tmp.dir.copy(camera.position).sub(tgt).normalize();
      tmp.want.copy(tgt).addScaledVector(tmp.dir, stand);
      dampVec(camera.position, tmp.want, 1.5 + 11 * k * k, dt);
      fovTarget = WARP_FOV;
      warpTarget = k > 0.25 ? 1 : 0.3;
      if (k >= 1) {
        s.mode = "wait";
        void completeWarp();
      }
    } else if (s.mode === "wait") {
      fovTarget = WARP_FOV;
      warpTarget = 1;
    } else if (s.mode === "out") {
      s.t += dt;
      dampVec(camera.position, home, 2.1, dt);
      if (controls) dampVec(controls.target, ORIGIN, 4, dt);
      warpTarget = s.t < 0.25 ? 0.8 : 0;
      const settled = camera.position.distanceTo(home) < extent * 0.01 + 0.05 && Math.abs(camera.fov - BASE_FOV) < 0.15;
      if (settled || s.t > 3.2) s.mode = "idle";
    }

    camera.fov = damp(camera.fov, fovTarget, s.mode === "out" ? 2.2 : 5, dt);
    camera.updateProjectionMatrix();
    warpFx.intensity = damp(warpFx.intensity, warpTarget, warpTarget > warpFx.intensity ? 6 : 3, dt);
    if (s.mode !== "idle") {
      if (controls) {
        camera.lookAt(controls.target);
        controls.update();
      } else camera.lookAt(ORIGIN);
      return;
    }

    // Idle: zoom toward the cursor, or lock onto and follow the selected planet.
    const f = follow.current;
    const P = f.id !== null ? planetPositions.get(f.id) : undefined;
    if (!controls) return;
    controls.zoomToCursor = !P;
    if (!P) {
      controls.minDistance = 0.8;
      return;
    }
    const r = planetRadii.get(f.id!) ?? 1;
    controls.minDistance = Math.max(r * 1.35, 0.5);
    if (f.has) {
      // Ride along with the planet: translate camera and target by its motion this frame.
      tmp.delta.subVectors(P, f.last);
      camera.position.add(tmp.delta);
      controls.target.add(tmp.delta);
    }
    f.last.copy(P);
    f.has = true;
    f.t += dt;
    // Initial focus: centre the planet and dolly in to a comfortable framing (then hand control back).
    dampVec(controls.target, P, f.t < 1.5 ? 6 : 12, dt);
    if (f.t < 1.5) {
      const want = r * 5 + 2.5;
      const dist = camera.position.distanceTo(controls.target);
      if (dist > want) {
        tmp.dir.copy(camera.position).sub(controls.target).normalize();
        camera.position.copy(controls.target).addScaledVector(tmp.dir, damp(dist, want, 2.6, dt));
      }
    }
  });
  return null;
}

function Scene({ view }: { view: NodeView }) {
  const high = useStore((s) => s.quality === "high");
  const { planets, cluster } = useMemo(() => layoutPlanets(view.children), [view.children]);
  const maxBytes = view.children[0]?.physical_bytes ?? 1;
  const extent = Math.max(systemExtent(planets, cluster), 16);
  const beltOrbit = STAR_RADIUS + 1.7;

  return (
    <>
      <OrbitClock />
      <LabelProjector />
      <Skybox resolution={high ? 1024 : 512} />
      <Starfield count={high ? 9000 : 4000} />
      <WarpStreaks />
      <ambientLight intensity={0.05} />
      <pointLight position={[0, 0, 0]} intensity={2.6} decay={0} color="#fff1e0" />
      <Sun radius={STAR_RADIUS} high={high} />
      <Label3D k="star" y={STAR_RADIUS + 1.1} title={view.name} sub={`${formatBytes(view.physical_bytes)} · ${view.child_count} folders`} accent />
      {planets.map((p, i) => (
        <PlanetSystem key={p.child.id} p={p} index={i} total={planets.length} maxBytes={maxBytes} />
      ))}
      {cluster && <ClusterPlanet c={cluster} />}
      <AsteroidBelt files={view.top_files} innerOrbit={beltOrbit} />
      <CameraRig extent={extent} viewId={view.id} />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.55}
        zoomSpeed={1.4}
        zoomToCursor
        minDistance={0.8}
        maxDistance={extent * 3.2}
      />
      {high && (
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur luminanceThreshold={1.05} intensity={0.45} />
          <Vignette darkness={0.45} offset={0.25} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  );
}

export default function Cosmos() {
  const view = useStore((s) => s.view);
  const quality = useStore((s) => s.quality);
  const high = quality === "high";
  return (
    <Canvas
      key={quality}
      flat={high}
      dpr={high ? [1, 2] : [1, 1.25]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: BASE_FOV, near: 0.05, far: 8000, position: [0, 20, 40] }}
      onCreated={({ gl }) => gl.setClearColor("#04060c")}
      onPointerMissed={() => useStore.getState().setSelected(null)}
    >
      {view && <Scene view={view} />}
    </Canvas>
  );
}
