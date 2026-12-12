/**
 * The active folder as a star: animated granulating photosphere with a
 * blackbody ramp and limb darkening, an additive billboarded corona with
 * streaming rays, and a faint anamorphic lens-flare halo.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { NOISE, OUTPUT } from "./glsl";

const sphereVertex = /* glsl */ `
  varying vec3 vObj;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  void main() {
    vObj = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const photosphereFragment = /* glsl */ `
  ${NOISE}
  uniform float uTime;
  uniform float uIntensity;
  varying vec3 vObj;
  varying vec3 vNormalW;
  varying vec3 vWorld;

  vec3 blackbody(float h) {
    vec3 c0 = srgb(vec3(0.851, 0.306, 0.122));   // #D94E1F deep orange
    vec3 c1 = srgb(vec3(1.0, 0.56, 0.22));
    vec3 c2 = srgb(vec3(1.0, 0.82, 0.52));
    vec3 c3 = srgb(vec3(1.0, 0.965, 0.839));     // #FFF6D6 white-hot
    vec3 c = mix(c0, c1, smoothstep(0.0, 0.35, h));
    c = mix(c, c2, smoothstep(0.35, 0.7, h));
    return mix(c, c3, smoothstep(0.7, 1.0, h));
  }

  void main() {
    vec3 n = normalize(vObj);
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorld);
    float mu = clamp(dot(N, V), 0.0, 1.0);
    float t = uTime * 0.07;
    vec3 p = n * 3.2;
    vec3 warp = vec3(snoise(p + vec3(t, 0.0, 0.0)), snoise(p + vec3(0.0, t, 5.2)), snoise(p + vec3(3.1, 0.0, t)));
    float turb = fbm(p * 1.1 + warp * 0.7 + vec3(0.0, t * 0.6, 0.0));
    // Granulation: bright cell centres, dark intergranular lanes.
    vec2 cells = worley(n * 18.0 + warp * 0.4 + vec3(t * 2.0));
    float gran = smoothstep(0.0, 0.55, cells.y - cells.x);
    float heat = 0.42 + 0.3 * turb + 0.32 * gran;
    float spots = smoothstep(0.62, 0.82, snoise(n * 2.3 + vec3(t * 0.15)));
    heat *= 1.0 - 0.55 * spots;
    float limb = 0.28 + 0.72 * pow(mu, 0.42);           // limb darkening
    heat *= 0.75 + 0.25 * mu;
    vec3 col = blackbody(clamp(heat, 0.0, 1.0)) * limb * uIntensity;
    col += srgb(vec3(1.0, 0.45, 0.18)) * pow(1.0 - mu, 4.0) * 0.8 * uIntensity;   // chromosphere
    gl_FragColor = vec4(col, 1.0);
    ${OUTPUT}
  }
`;

const billboardVertex = /* glsl */ `
  uniform float uSize;
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uSize;
    gl_Position = projectionMatrix * mv;
  }
`;

const coronaFragment = /* glsl */ `
  ${NOISE}
  uniform float uTime;
  uniform float uRadii;       // billboard half-size in star radii
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    float rr = length(vUv) * uRadii;            // distance in star radii
    if (rr < 0.9) discard;
    float ang = atan(vUv.y, vUv.x);
    vec2 dirv = vec2(cos(ang), sin(ang));
    float t = uTime * 0.05;
    float rays = fbm(vec3(dirv * 2.6, t)) * 0.5 + 0.5;
    rays = pow(rays, 2.2);
    float fine = snoise(vec3(dirv * 11.0, rr * 0.35 - uTime * 0.12)) * 0.5 + 0.5;
    float x = max(rr - 1.0, 0.0);
    float inner = exp(-x * 3.2);
    float outer = exp(-x * 0.85) * (0.25 + 0.75 * rays) * (0.7 + 0.3 * fine);
    float glow = inner * 0.9 + outer * 0.42;
    glow *= (1.0 - smoothstep(uRadii * 0.55, uRadii, rr));
    vec3 col = mix(srgb(vec3(1.0, 0.62, 0.3)), srgb(vec3(1.0, 0.9, 0.75)), inner);
    gl_FragColor = vec4(col * glow * uIntensity, 1.0);
    ${OUTPUT}
  }
`;

const flareFragment = /* glsl */ `
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv;
    // Thin anamorphic streak + soft veiling glare (no hard halo ring).
    float streak = exp(-abs(p.y) * 420.0) * exp(-abs(p.x) * 7.0);
    float glare = exp(-length(p) * 14.0);
    vec3 col = vec3(0.55, 0.7, 1.0) * streak * 0.2 + vec3(1.0, 0.78, 0.55) * glare * 0.12;
    gl_FragColor = vec4(col * uIntensity, 1.0);
    ${OUTPUT}
  }
`;

export function Sun({ radius, high }: { radius: number; high: boolean }) {
  const mats = useMemo(() => {
    const defines = { OCTAVES: high ? 5 : 3 };
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    return {
      photo: new THREE.ShaderMaterial({
        defines,
        vertexShader: sphereVertex,
        fragmentShader: photosphereFragment,
        uniforms: { uTime: { value: 0 }, uIntensity: { value: high ? 1.9 : 1.6 } },
      }),
      corona: new THREE.ShaderMaterial({
        defines,
        vertexShader: billboardVertex,
        fragmentShader: coronaFragment,
        uniforms: { uTime: { value: 0 }, uSize: { value: radius * 5.5 }, uRadii: { value: 5.5 }, uIntensity: { value: high ? 1.6 : 1.25 } },
        ...additive,
      }),
      flare: new THREE.ShaderMaterial({
        vertexShader: billboardVertex,
        fragmentShader: flareFragment,
        uniforms: { uSize: { value: radius * 26 }, uIntensity: { value: high ? 1 : 0.7 } },
        ...additive,
        depthTest: false,
      }),
    };
  }, [radius, high]);

  useEffect(
    () => () => {
      mats.photo.dispose();
      mats.corona.dispose();
      mats.flare.dispose();
    },
    [mats],
  );

  useFrame(({ clock }) => {
    mats.photo.uniforms.uTime.value = clock.elapsedTime;
    mats.corona.uniforms.uTime.value = clock.elapsedTime;
  });

  const segs = high ? 96 : 48;
  return (
    <group>
      <mesh material={mats.photo}>
        <sphereGeometry args={[radius, segs, segs]} />
      </mesh>
      <mesh material={mats.corona} raycast={() => null} frustumCulled={false} renderOrder={2}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh material={mats.flare} raycast={() => null} frustumCulled={false} renderOrder={11}>
        <planeGeometry args={[2, 2]} />
      </mesh>
    </group>
  );
}
