import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { fallbackMapFaces } from "./fallback-map";
import { lightState, type Session } from "./rules";
import type { Materials } from "./materials";
import { lightsLit } from "@/game/render-performance";
import { useRef } from "react";
import { MAP_LADDER, VENT_DROP, VENT_DROP_HALF_DEPTH, VENT_DROP_HALF_WIDTH } from "./uploaded-map";

export function FallbackMap({ session, mats }: { session: Session; mats: Materials }) {
  const faces = useMemo(() => {
    const data = fallbackMapFaces();
    return (["walls", "floor", "ceiling"] as const).map(name => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(data[name], 3));
      geometry.computeVertexNormals(); geometry.computeBoundingSphere();
      const material = mats[name === "walls" ? "wall" : name].clone();
      material.side = THREE.DoubleSide;
      if (name === "ceiling") {
        material.onBeforeCompile = shader => {
          shader.vertexShader = "varying vec3 brWorldPosition;\n" + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", "brWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>");
          shader.fragmentShader = "varying vec3 brWorldPosition;\n" + shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
            bool ladderHatch = abs(brWorldPosition.x - ${MAP_LADDER.x.toFixed(4)}) < 1.1 &&
              brWorldPosition.z >= ${(MAP_LADDER.z - 1.5).toFixed(4)} && brWorldPosition.z <= ${(MAP_LADDER.z + 1.5).toFixed(4)};
            bool ventDrop = abs(brWorldPosition.x - ${VENT_DROP.x.toFixed(4)}) < ${VENT_DROP_HALF_WIDTH.toFixed(4)} &&
              abs(brWorldPosition.z - ${VENT_DROP.z.toFixed(4)}) < ${VENT_DROP_HALF_DEPTH.toFixed(4)};
            if (ladderHatch || ventDrop) discard;`);
        };
        material.customProgramCacheKey = () => "backrooms-roof-openings";
      }
      return { name, geometry, material, color: material.color.clone() };
    });
  }, [mats]);
  const lastLit = useRef<boolean | null>(null);
  useFrame(({ gl }) => {
    gl.domElement.parentElement?.setAttribute("data-scene-ready", "1");
    gl.domElement.parentElement?.setAttribute("data-map-fallback", "1");
    const state = lightState(session.elapsed, session.timeLimit);
    const lit = lightsLit(state, session.elapsed);
    if (lastLit.current === lit) return;
    lastLit.current = lit;
    for (const face of faces) face.material.color.copy(face.color).multiplyScalar(lit ? 1 : .08);
  });
  return <group name="recovered-lobby-faces">{faces.map(face => <mesh key={face.name} geometry={face.geometry} material={face.material} />)}</group>;
}