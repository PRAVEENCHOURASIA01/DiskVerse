/**
 * Deep-space environment: a domain-warped Milky Way skybox (baked once into a
 * cube map so it costs nothing per frame), a three-shell parallax starfield with
 * stellar colour temperatures and scintillation, and warp star-streaks.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { NOISE, OUTPUT } from "./glsl";
import { warpFx } from "./fx";

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const skyFragment = /* glsl */ `
  ${NOISE}
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    vec3 gN = normalize(vec3(0.22, 1.0, 0.38));          // galactic pole
    float lat = dot(d, gN);
    vec3 q = d * 2.1;
    vec3 w = vec3(fbm(q + 1.3), fbm(q + 7.1), fbm(q + 3.7));
    float n1 = fbm(q * 1.7 + w * 1.9);
    float width = 0.15 + 0.07 * n1;
    float band = exp(-pow(lat / width, 2.0));
    float halo = exp(-pow(lat / 0.55, 2.0));
    float dust = smoothstep(-0.05, 0.55, fbm(q * 3.4 + w * 2.6));
    float wisps = smoothstep(0.05, 0.85, fbm(q * 1.3 + w * 3.2 + 5.0));

    vec3 coreDir = normalize(vec3(-0.78, 0.14, -0.6));
    coreDir = normalize(coreDir - gN * dot(coreDir, gN));
    float core = pow(max(dot(d, coreDir), 0.0), 5.0);

    vec3 obsidian = srgb(vec3(0.016, 0.024, 0.047));      // #04060C
    vec3 indigo   = srgb(vec3(0.043, 0.075, 0.169));      // #0B132B
    vec3 teal     = srgb(vec3(0.063, 0.165, 0.227));      // #102A3A
    vec3 amber    = srgb(vec3(0.165, 0.110, 0.078));      // #2A1C14

    vec3 col = obsidian;
    col = mix(col, indigo, clamp(halo * (0.55 + 0.45 * n1), 0.0, 1.0) * 0.85);
    col += teal * wisps * (0.35 + 0.9 * halo) * 0.9;
    col += (indigo * 1.4 + amber * 1.8) * band * (0.55 + 0.55 * n1);
    col += amber * core * band * 5.0 + amber * core * 0.6;
    col *= 1.0 - dust * band * 0.78;
    // fine unresolved star glow inside the band
    col += vec3(0.9, 0.85, 0.8) * band * 0.004 * smoothstep(0.6, 1.0, snoise(d * 220.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Bakes the Milky Way into a cube texture and installs it as the scene background. */
export function Skybox({ resolution }: { resolution: number }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const rt = new THREE.WebGLCubeRenderTarget(resolution, { type: THREE.HalfFloatType, generateMipmaps: false });
    const skyScene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({ vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide, depthWrite: false });
    const geo = new THREE.SphereGeometry(10, 64, 32);
    skyScene.add(new THREE.Mesh(geo, mat));
    const cam = new THREE.CubeCamera(0.1, 100, rt);
    cam.update(gl, skyScene);
    const prev = scene.background;
    scene.background = rt.texture;
    geo.dispose();
    mat.dispose();
    return () => {
      scene.background = prev;
      rt.dispose();
    };
  }, [gl, scene, resolution]);
  return null;
}

const starVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float s1 = sin(uTime * (1.3 + aPhase * 2.7) + aPhase * 40.0);
    float s2 = sin(uTime * (0.6 + aPhase) + aPhase * 13.0);
    vTwinkle = 0.78 + 0.22 * s1 * s2;
    vColor = aColor;
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * mv;
  }
`;

const starFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float core = exp(-d * d * 9.0);
    float halo = exp(-d * 4.0) * 0.18;
    float a = (core + halo) * vTwinkle;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor * a, 1.0);
    ${OUTPUT}
  }
`;

// Stellar classes by approximate share of bright naked-eye stars.
const STAR_CLASSES: { color: string; weight: number }[] = [
  { color: "#CAD7FF", weight: 0.17 }, // O/B blue-white
  { color: "#EEF1FF", weight: 0.13 }, // A white
  { color: "#FFF4EA", weight: 0.38 }, // G solar
  { color: "#FFD2A1", weight: 0.22 }, // K amber
  { color: "#FFB98A", weight: 0.1 }, // M
];

function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Three concentric shells → visible parallax when the camera orbits. */
export function Starfield({ count }: { count: number }) {
  const { gl } = useThree();
  const { geometry, material } = useMemo(() => {
    const rnd = mulberry(1337);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const shells = [
      { r: 900, share: 0.12 },
      { r: 1600, share: 0.3 },
      { r: 2600, share: 0.58 },
    ];
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const u = rnd();
      const shell = u < shells[0].share ? shells[0] : u < shells[0].share + shells[1].share ? shells[1] : shells[2];
      // Uniform on the sphere, with a mild concentration toward the galactic plane.
      let x = rnd() * 2 - 1, y = rnd() * 2 - 1, z = rnd() * 2 - 1;
      const gx = 0.22, gy = 1, gz = 0.38;
      const gLen = Math.hypot(gx, gy, gz);
      const dp = (x * gx + y * gy + z * gz) / gLen;
      if (rnd() < 0.35) {
        x -= (dp * gx) / gLen * 0.8;
        y -= (dp * gy) / gLen * 0.8;
        z -= (dp * gz) / gLen * 0.8;
      }
      const len = Math.hypot(x, y, z) || 1;
      const r = shell.r * (0.92 + rnd() * 0.16);
      pos.set([(x / len) * r, (y / len) * r, (z / len) * r], i * 3);
      let w = rnd();
      let cls = STAR_CLASSES[0];
      for (const k of STAR_CLASSES) {
        if (w < k.weight) {
          cls = k;
          break;
        }
        w -= k.weight;
      }
      // Power-law brightness: a few bright stars, many faint ones.
      const mag = Math.pow(rnd(), 6);
      const bright = 0.35 + mag * 2.4;
      c.set(cls.color).multiplyScalar(bright);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = 1.4 + mag * 4.2 + (shell.r < 1000 ? 0.6 : 0);
      phase[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { geometry: g, material: m };
  }, [count]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPixelRatio.value = gl.getPixelRatio();
  });

  return <points geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />;
}

const streakVertex = /* glsl */ `
  attribute float aEnd;
  attribute float aSeed;
  uniform float uWarp;
  uniform float uTravel;
  varying float vA;
  void main() {
    vec3 p = position;
    float depth = mod(-p.z - uTravel * (0.6 + aSeed * 0.9), 110.0) + 2.0;
    p.z = -depth - aEnd * uWarp * (5.0 + aSeed * 16.0);
    vA = uWarp * (1.0 - aEnd * 0.92) * (1.0 - smoothstep(55.0, 110.0, depth)) * smoothstep(2.0, 8.0, depth);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const streakFragment = /* glsl */ `
  varying float vA;
  void main() {
    if (vA < 0.003) discard;
    gl_FragColor = vec4(vec3(0.78, 0.86, 1.0) * vA * 1.6, 1.0);
    ${OUTPUT}
  }
`;

/** Radial star-streak burst locked to the camera, driven by warpFx.intensity. */
export function WarpStreaks() {
  const { camera } = useThree();
  const { object, material } = useMemo(() => {
    const n = 520;
    const rnd = mulberry(99);
    const pos = new Float32Array(n * 6);
    const end = new Float32Array(n * 2);
    const seed = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 1.2 + Math.pow(rnd(), 0.6) * 14;
      const z = -rnd() * 110;
      const s = rnd();
      for (let k = 0; k < 2; k++) {
        pos.set([Math.cos(a) * r, Math.sin(a) * r, z], (i * 2 + k) * 3);
        end[i * 2 + k] = k;
        seed[i * 2 + k] = s;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: streakVertex,
      fragmentShader: streakFragment,
      uniforms: { uWarp: { value: 0 }, uTravel: { value: 0 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const o = new THREE.LineSegments(g, m);
    o.frustumCulled = false;
    o.matrixAutoUpdate = false;
    o.renderOrder = 10;
    return { object: o, material: m };
  }, []);

  useEffect(
    () => () => {
      object.geometry.dispose();
      material.dispose();
    },
    [object, material],
  );

  useFrame((_, dt) => {
    warpFx.travel += dt * warpFx.intensity * 95;
    material.uniforms.uWarp.value = warpFx.intensity;
    material.uniforms.uTravel.value = warpFx.travel;
    object.visible = warpFx.intensity > 0.002;
    object.matrix.copy(camera.matrixWorld);
    object.matrixWorldNeedsUpdate = true;
  });

  return <primitive object={object} raycast={() => null} />;
}
