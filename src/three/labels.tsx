/**
 * Lightweight 3D labels: one DOM overlay rendered by the main React root,
 * positioned every frame by projecting anchor objects. (drei's <Html> spins up
 * a React root per label, which races with React 19 unmounts.)
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { labelElements as elements, useLabels } from "./labelStore";

const anchors = new Map<string, { obj: THREE.Object3D; y: number }>();

/** Place inside a group: the label follows that group's world position. */
export function Label3D({ k, y, title, sub, accent }: { k: string; y: number; title: string; sub?: string; accent?: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useEffect(() => {
    if (!ref.current) return;
    anchors.set(k, { obj: ref.current, y });
    return () => {
      anchors.delete(k);
    };
  }, [k, y]);
  useEffect(() => {
    useLabels.getState().put({ key: k, title, sub, accent });
  }, [k, title, sub, accent]);
  useEffect(() => () => useLabels.getState().drop(k), [k]);
  return <group ref={ref} />;
}

const tmp = new THREE.Vector3();

export function LabelProjector() {
  useFrame(({ camera, size }) => {
    for (const [k, a] of anchors) {
      const el = elements.get(k);
      if (!el) continue;
      tmp.set(0, a.y, 0);
      a.obj.localToWorld(tmp);
      tmp.project(camera);
      if (tmp.z > 1 || tmp.z < -1) {
        el.style.visibility = "hidden";
        continue;
      }
      const x = ((tmp.x + 1) / 2) * size.width;
      const yy = ((1 - tmp.y) / 2) * size.height;
      el.style.visibility = "visible";
      el.style.transform = `translate(${x.toFixed(1)}px, ${yy.toFixed(1)}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

