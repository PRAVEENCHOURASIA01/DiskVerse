import * as THREE from "three";

/** Procedural "biome" surfaces for the Type lens (High quality only). */
const vertexShader = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  void main() {
    vPos = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const fragmentShader = /* glsl */ `
  uniform int uBiome;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uHighlight;
  varying vec3 vPos;
  varying vec3 vNormalW;
  varying vec3 vWorld;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
    return s;
  }

  void main() {
    vec3 n = normalize(vPos);
    vec3 col;
    if (uBiome == 0) {
      // Code: glowing circuit grid
      vec2 uv = vec2(atan(n.z, n.x) / 6.2831 + 0.5, acos(clamp(n.y, -1.0, 1.0)) / 3.14159);
      vec2 g = abs(fract(uv * vec2(24.0, 12.0)) - 0.5);
      float line = 1.0 - smoothstep(0.0, 0.07, min(g.x, g.y));
      float pulse = 0.5 + 0.5 * sin(uTime * 2.0 + uv.y * 30.0);
      col = mix(vec3(0.02, 0.08, 0.07), uColor, 0.3) + uColor * line * (0.5 + 0.7 * pulse);
    } else if (uBiome == 1) {
      // Media: banded gas giant
      float bands = sin(n.y * 18.0 + fbm(n * 3.0 + vec3(uTime * 0.05, 0.0, 0.0)) * 4.0);
      col = mix(uColor * 0.5, mix(uColor, vec3(1.0, 0.92, 0.75), 0.4), 0.5 + 0.5 * bands);
    } else if (uBiome == 2) {
      // Images: ocean & forest world
      float h = fbm(n * 2.5);
      vec3 ocean = vec3(0.05, 0.22, 0.55);
      vec3 land = vec3(0.12, 0.45, 0.2);
      if (h < 0.5) col = mix(ocean * 0.6, ocean, h * 2.0);
      else if (h < 0.53) col = vec3(0.75, 0.7, 0.45);
      else col = mix(land, land * 0.55, (h - 0.53) * 3.0);
      if (abs(n.y) > 0.86) col = vec3(0.92);
    } else if (uBiome == 3) {
      // Archives: cratered rock
      float h = fbm(n * 4.0);
      float crater = smoothstep(0.55, 0.62, noise(n * 7.0));
      col = mix(vec3(0.35, 0.32, 0.3), uColor, 0.3) * (0.6 + 0.6 * h) - crater * 0.15;
    } else if (uBiome == 4) {
      // Documents: sand dunes
      float d = sin((n.x + n.z) * 20.0 + fbm(n * 3.0) * 6.0);
      col = mix(uColor * 0.7, uColor, 0.5 + 0.5 * d);
    } else {
      col = uColor * (0.65 + 0.35 * fbm(n * 3.0));
    }
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(-vWorld);
    float diff = max(dot(N, L), 0.0);
    vec3 V = normalize(cameraPosition - vWorld);
    float rim = pow(1.0 - max(dot(V, N), 0.0), 3.0);
    vec3 outc = col * (0.2 + 0.95 * diff) + uColor * rim * 0.5 + uHighlight * uColor * 0.35;
    gl_FragColor = vec4(outc, 1.0);
  }
`;

export function createBiomeMaterial(biome: number, color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uBiome: { value: biome },
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uHighlight: { value: 0 },
    },
  });
}
