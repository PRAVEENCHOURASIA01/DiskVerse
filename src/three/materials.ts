/**
 * Planet-scale materials. Every surface is lit from the star at the world
 * origin, so each planet shows a day side, a soft twilight terminator and a
 * dark night side regardless of lens.
 */
import * as THREE from "three";
import { BUMP, NOISE, OUTPUT, RING } from "./glsl";

const surfaceVertex = /* glsl */ `
  varying vec3 vObj;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying vec3 vCenter;
  void main() {
    vObj = normalize(position);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const surfaceFragment = /* glsl */ `
  ${NOISE}
  ${BUMP}
  ${RING}
  uniform vec3 uColor;
  uniform int uBiome;          // -1 = lens tint (size/age), 0..5 = type biomes
  uniform float uTime;
  uniform float uHighlight;
  uniform float uSeed;
  uniform float uHot;          // size lens: 0.5 at ≥1 GB, 1 at ≥10 GB → magma fissures on the night side
  uniform float uHasRing;
  uniform vec3 uRingNormal;
  uniform vec2 uRingRange;
  uniform float uRadius;
  varying vec3 vObj;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  varying vec3 vCenter;

  vec2 sphereUv(vec3 n) {
    return vec2(atan(n.z, n.x) / 6.28318 + 0.5, acos(clamp(n.y, -1.0, 1.0)) / 3.14159);
  }

  void main() {
    vec3 n = normalize(vObj);
    vec3 p = n + vec3(uSeed * 7.31, uSeed * 3.17, uSeed * 5.13);
    vec3 N = normalize(vNormalW);
    vec3 L = normalize(-vWorld);
    vec3 V = normalize(cameraPosition - vWorld);

    vec3 albedo;
    vec3 night = vec3(0.0);
    float specMask = 0.0;
    float specPow = 24.0;
    float height = 0.0;
    float bumpScale = 0.0;
    float cloud = 0.0;

    if (uBiome == 0) {
      // Code / dev: obsidian crust, circuit-city lights only on the night side.
      vec2 uv = sphereUv(n);
      vec2 g = uv * vec2(64.0, 32.0);
      vec2 cell = abs(fract(g) - 0.5);
      float trace = 1.0 - smoothstep(0.0, 0.06, min(cell.x, cell.y));
      float district = smoothstep(0.05, 0.45, fbm(p * 2.4));
      vec3 id = floor(vec3(g, 0.0));
      float node = step(0.82, hash33(id + uSeed).x) * (1.0 - smoothstep(0.08, 0.2, length(fract(g) - 0.5)));
      float poleFade = 1.0 - smoothstep(0.75, 0.98, abs(n.y));
      vec3 cyan = srgb(vec3(0.27, 0.92, 1.0));
      vec3 emerald = srgb(vec3(0.2, 1.0, 0.62));
      vec3 lightCol = mix(cyan, emerald, smoothstep(-0.3, 0.4, snoise(p * 3.0)));
      float flicker = 0.85 + 0.15 * sin(uTime * 3.0 + hash33(id).y * 40.0);
      night = lightCol * (trace * 0.55 + node * 2.6) * district * poleFade * flicker * 2.2;
      height = fbm(p * 4.0) * 0.5;
      bumpScale = 0.6;
      albedo = srgb(vec3(0.055, 0.065, 0.08)) * (0.7 + 0.6 * height) + uColor * trace * district * 0.03;
      specMask = 0.35;
      specPow = 70.0;
    } else if (uBiome == 1) {
      // Media: domain-warped banded gas giant with differential rotation.
      float lat = n.y;
      float rot = uTime * 0.03 * (0.6 + 0.4 * sin(lat * 9.0));
      vec3 q = vec3(n.x * cos(rot) - n.z * sin(rot), n.y, n.x * sin(rot) + n.z * cos(rot)) + uSeed;
      vec3 w = vec3(fbm(q * vec3(1.5, 5.0, 1.5)), fbm(q * vec3(1.5, 5.0, 1.5) + 4.3), 0.0);
      float b = lat * 7.5 + w.x * 1.6 + 0.3 * snoise(vec3(lat * 34.0, q.x * 2.0, q.z * 2.0));
      vec3 cream = mix(uColor, srgb(vec3(1.0, 0.93, 0.8)), 0.6);
      vec3 dark = uColor * 0.35 + srgb(vec3(0.16, 0.08, 0.04));
      albedo = mix(uColor * 0.62, cream, 0.5 + 0.5 * sin(b * 3.0));
      albedo = mix(albedo, dark, smoothstep(0.55, 0.95, sin(b * 1.3 + w.y * 2.0)) * 0.7);
      // Great storm.
      vec3 spot = normalize(vec3(0.8, -0.32, 0.5));
      float s = length((n - spot) * vec3(1.0, 2.2, 1.0));
      albedo = mix(albedo, srgb(vec3(0.75, 0.33, 0.18)), (1.0 - smoothstep(0.08, 0.2, s)) * 0.85);
      specMask = 0.05;
    } else if (uBiome == 2) {
      // Images / design: continents, specular oceans, drifting clouds.
      float h = fbm(p * 1.7 + 0.45 * vec3(fbm(p * 3.0), fbm(p * 3.0 + 9.0), 0.0));
      vec3 deep = mix(srgb(vec3(0.02, 0.07, 0.2)), uColor * 0.4, 0.35);
      vec3 shallow = mix(srgb(vec3(0.05, 0.28, 0.45)), uColor * 0.8, 0.3);
      vec3 sand = srgb(vec3(0.72, 0.66, 0.48));
      vec3 green = srgb(vec3(0.12, 0.36, 0.14));
      vec3 rock = srgb(vec3(0.34, 0.28, 0.22));
      if (h < 0.04) {
        albedo = mix(deep, shallow, smoothstep(-0.4, 0.04, h));
        specMask = 1.0;
        specPow = 90.0;
      } else {
        albedo = mix(sand, green, smoothstep(0.04, 0.1, h));
        albedo = mix(albedo, rock, smoothstep(0.3, 0.5, h));
        albedo = mix(albedo, vec3(0.9), smoothstep(0.55, 0.62, h));
        height = h;
        bumpScale = 0.9;
        specMask = 0.04;
      }
      float ice = smoothstep(0.78, 0.86, abs(n.y) + 0.06 * snoise(p * 6.0));
      albedo = mix(albedo, vec3(0.92, 0.95, 1.0), ice);
      float drift = uTime * 0.012;
      vec3 cp = vec3(n.x * cos(drift) - n.z * sin(drift), n.y, n.x * sin(drift) + n.z * cos(drift)) * 2.4 + uSeed;
      cloud = smoothstep(0.05, 0.55, fbm(cp + 0.5 * snoise(cp * 0.7)));
    } else if (uBiome == 3) {
      // Archives / system: cratered metallic-volcanic world with sharp ridges.
      vec2 w1 = worley(p * 2.6);
      vec2 w2 = worley(p * 6.5 + 3.0);
      float crater = (1.0 - smoothstep(0.18, 0.42, w1.x)) * 0.6 + (1.0 - smoothstep(0.12, 0.3, w2.x)) * 0.35;
      float rim = (1.0 - smoothstep(0.0, 0.06, abs(w1.x - 0.44))) * 0.5;
      float r = ridged(p * 3.2);
      height = r * 0.8 - crater + rim;
      bumpScale = 1.4;
      vec3 metal = mix(srgb(vec3(0.3, 0.29, 0.28)), uColor, 0.25);
      albedo = metal * (0.55 + 0.6 * r) * (1.0 - crater * 0.45);
      specMask = 0.35 + 0.9 * pow(r, 3.0);
      specPow = 110.0;
      night = srgb(vec3(1.0, 0.32, 0.06)) * pow(1.0 - abs(snoise(p * 4.5)), 28.0) * smoothstep(0.1, 0.6, fbm(p * 1.4 + 3.0)) * 0.9;
    } else if (uBiome == 4) {
      // Documents: wind-sculpted dunes.
      float d = sin((n.x * 0.7 + n.z) * 26.0 + fbm(p * 3.0) * 6.0);
      height = d * 0.15 + fbm(p * 5.0) * 0.2;
      bumpScale = 0.7;
      albedo = mix(uColor * 0.62, uColor * 1.05, 0.5 + 0.5 * d);
      specMask = 0.06;
    } else {
      // Lens tint (size / age) and "other": a rocky world whose palette is the lens colour.
      float h = fbm(p * 2.2);
      float bands = snoise(vec3(n.y * 4.0, p.x * 0.6, p.z * 0.6));
      height = h;
      bumpScale = 0.7;
      albedo = uColor * (0.5 + 0.38 * h + 0.12 * bands);
      albedo = mix(albedo, uColor * 0.32, smoothstep(0.25, 0.6, fbm(p * 4.0 + 2.0)) * 0.5);
      specMask = 0.08;
      if (uHot > 0.0) {
        // Fine magma fissures, only where the crust is thin (masked by large-scale noise).
        float vein = 1.0 - smoothstep(0.0, 0.035, abs(snoise(p * 3.8)));
        float mask = smoothstep(0.0, 0.5, fbm(p * 1.3 + 7.0));
        night = uColor * vein * mask * 1.3 * uHot;
      }
    }

    if (bumpScale > 0.0) N = bumpNormal(N, vWorld, height * 0.035 * uRadius, bumpScale);

    // Ring shadow cast onto the globe.
    float shadow = 1.0;
    if (uHasRing > 0.5) {
      float dn = dot(L, uRingNormal);
      if (abs(dn) > 1e-4) {
        float t = dot(vCenter - vWorld, uRingNormal) / dn;
        if (t > 0.0) {
          float r = length(vWorld + L * t - vCenter);
          shadow = 1.0 - 0.7 * ringDensity((r - uRingRange.x) / (uRingRange.y - uRingRange.x));
        }
      }
    }

    float ndl = dot(N, L);
    float day = smoothstep(-0.1, 0.28, ndl);
    float twilight = smoothstep(-0.3, 0.02, ndl) * (1.0 - smoothstep(0.02, 0.3, ndl));
    vec3 sunCol = srgb(vec3(1.0, 0.96, 0.9));
    float diff = max(ndl, 0.0);

    vec3 col = albedo * sunCol * day * (0.18 + 1.05 * diff) * shadow;
    col += albedo * srgb(vec3(0.95, 0.42, 0.2)) * twilight * 0.22;
    col += albedo * 0.012;                                      // starlight on the night side
    vec3 H = normalize(L + V);
    col += sunCol * pow(max(dot(N, H), 0.0), specPow) * specMask * day * shadow * (1.0 - cloud);
    if (cloud > 0.0) {
      vec3 cloudLit = vec3(0.95) * (0.08 + day * (0.2 + 0.95 * diff)) * shadow;
      col = mix(col, cloudLit, cloud * 0.88);
    }
    col += night * (1.0 - day) * (1.0 - cloud * 0.7);

    float fres = pow(1.0 - max(dot(normalize(vNormalW), V), 0.0), 2.5);
    col += uColor * fres * uHighlight * 0.55;
    gl_FragColor = vec4(col, 1.0);
    ${OUTPUT}
  }
`;

export interface SurfaceParams {
  color: string;
  radius: number;
  biome: number;
  seed: number;
  hot: number;
  high: boolean;
}

export function createSurfaceMaterial({ color, radius, biome, seed, hot, high }: SurfaceParams): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: { OCTAVES: high ? 5 : 3 },
    vertexShader: surfaceVertex,
    fragmentShader: surfaceFragment,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uBiome: { value: biome },
      uTime: { value: 0 },
      uHighlight: { value: 0 },
      uSeed: { value: seed },
      uHot: { value: hot },
      uHasRing: { value: 0 },
      uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
      uRingRange: { value: new THREE.Vector2(1, 2) },
      uRadius: { value: radius },
    },
  });
}

const shellVertex = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const atmosphereFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 L = normalize(-vWorld);
    float fres = pow(1.0 - abs(dot(V, N)), 3.2);
    float lit = smoothstep(-0.35, 0.55, dot(N, L));
    // Forward scattering: brighter when looking toward the star through the limb.
    float forward = pow(max(dot(-V, L), 0.0), 6.0) * 0.8;
    vec3 col = mix(vec3(1.0, 0.5, 0.26), uColor, smoothstep(-0.1, 0.5, dot(N, L)));
    float a = fres * (0.06 + 0.94 * lit + forward) * uStrength;
    gl_FragColor = vec4(col * a, 1.0);
    ${OUTPUT}
  }
`;

export function createAtmosphereMaterial(color: string, strength = 1): THREE.ShaderMaterial {
  const c = new THREE.Color(color).lerp(new THREE.Color("#9fd4ff"), 0.45);
  return new THREE.ShaderMaterial({
    vertexShader: shellVertex,
    fragmentShader: atmosphereFragment,
    uniforms: { uColor: { value: c }, uStrength: { value: strength } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

const ringVertex = /* glsl */ `
  varying float vR;
  varying vec3 vWorld;
  varying vec3 vCenter;
  varying vec3 vNormalW;
  void main() {
    vR = length(position.xy);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const ringFragment = /* glsl */ `
  ${RING}
  uniform vec3 uColor;
  uniform float uInner;
  uniform float uOuter;
  uniform float uPlanetR;
  varying float vR;
  varying vec3 vWorld;
  varying vec3 vCenter;
  varying vec3 vNormalW;
  void main() {
    float x = (vR - uInner) / (uOuter - uInner);
    float dens = ringDensity(x);
    if (dens < 0.01) discard;
    vec3 L = normalize(-vWorld);
    // Planet shadow on the rings: does the ray toward the star hit the globe?
    vec3 oc = vWorld - vCenter;
    float b = dot(oc, L);
    float c = dot(oc, oc) - uPlanetR * uPlanetR;
    float h = b * b - c;
    float shadow = (b < 0.0) ? mix(1.0, 0.08, smoothstep(-0.02, 0.06, h / (uPlanetR * uPlanetR))) : 1.0;
    float lit = 0.3 + 0.7 * abs(dot(normalize(vNormalW), L));
    vec3 col = mix(uColor, vec3(0.96, 0.92, 0.84), 0.55) * (0.75 + 0.25 * sin(x * 97.0));
    gl_FragColor = vec4(col * lit * shadow, dens * 0.82);
    ${OUTPUT}
  }
`;

export function createRingMaterial(color: string, inner: number, outer: number, planetR: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: ringVertex,
    fragmentShader: ringFragment,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uInner: { value: inner },
      uOuter: { value: outer },
      uPlanetR: { value: planetR },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
}

const orbitVertex = /* glsl */ `
  attribute float aT;
  varying float vT;
  void main() {
    vT = aT;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const orbitFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uHead;
  uniform float uBase;
  uniform float uBoost;
  varying float vT;
  void main() {
    float d = fract(uHead - vT);                  // 0 at the planet, growing behind it
    float wake = pow(1.0 - d, 4.5);
    float lead = smoothstep(0.985, 1.0, d) * 0.4; // tiny bright lead-in just ahead
    float a = uBase + (0.5 + uBoost) * wake + lead * (0.4 + uBoost);
    gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
    ${OUTPUT}
  }
`;

export function createOrbitMaterial(color = "#9cc8ff"): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: orbitVertex,
    fragmentShader: orbitFragment,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uHead: { value: 0 },
      uBase: { value: 0.035 },
      uBoost: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
  });
}

const reticleVertex = /* glsl */ `
  uniform float uSize;
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uSize;
    gl_Position = projectionMatrix * mv;
  }
`;

const reticleFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    float aa = fwidth(r) * 1.2;
    float ring = (1.0 - smoothstep(0.0, aa, abs(r - 0.78) - 0.006));
    float ang = atan(vUv.y, vUv.x) + uTime * 0.35;
    float dashes = step(0.5, fract(ang * 12.0 / 6.28318));
    float outer = (1.0 - smoothstep(0.0, aa, abs(r - 0.9) - 0.004)) * dashes * 0.6;
    // Four cardinal ticks.
    vec2 a = abs(vUv);
    float tickH = step(a.y, 0.008) * step(0.84, a.x) * step(a.x, 0.99);
    float tickV = step(a.x, 0.008) * step(0.84, a.y) * step(a.y, 0.99);
    float alpha = (ring * 0.9 + outer + (tickH + tickV) * 0.9) * uOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor * 1.2, alpha);
    ${OUTPUT}
  }
`;

export function createReticleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: reticleVertex,
    fragmentShader: reticleFragment,
    uniforms: {
      uColor: { value: new THREE.Color("#7dd3fc") },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uSize: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}
