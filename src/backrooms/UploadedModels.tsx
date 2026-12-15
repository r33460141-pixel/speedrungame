import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import mapAsset from "@/assets/models/supplied-lobby.glb.asset.json";
import { AnimatedCharacter } from "./AnimatedCharacter";
import { MAP_TRANSFORM } from "./map-data";
import { lightState, type Player, type Session } from "./rules";
import { MAP_LADDER, VENT_DROP, VENT_DROP_HALF_DEPTH, VENT_DROP_HALF_WIDTH } from "./uploaded-map";
import { lightsLit } from "@/game/render-performance";

export function ImportedMap({ session }: { session: Session }) {
  const { scene } = useGLTF(mapAsset.url);
  const clone = useMemo(() => {
    const c = scene.clone(true);
    const materials: { material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
    c.traverse((o) => { if (o instanceof THREE.Mesh) {
      o.receiveShadow = true;
      const copy = (m: THREE.Material) => {
        const material = m.clone();
        {
          material.onBeforeCompile = (shader) => {
            shader.vertexShader = "varying vec3 brWorldPosition;\n" + shader.vertexShader;
            shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", "brWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>");
            shader.fragmentShader = "varying vec3 brWorldPosition;\n" + shader.fragmentShader;
            shader.fragmentShader = shader.fragmentShader.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
              bool ladderHatch = abs(brWorldPosition.x - ${MAP_LADDER.x.toFixed(4)}) < 1.1 &&
                brWorldPosition.z >= ${(MAP_LADDER.z - 1.5).toFixed(4)} && brWorldPosition.z <= ${(MAP_LADDER.z + 1.5).toFixed(4)};
              bool ventDrop = abs(brWorldPosition.x - ${VENT_DROP.x.toFixed(4)}) < ${VENT_DROP_HALF_WIDTH.toFixed(4)} &&
                abs(brWorldPosition.z - ${VENT_DROP.z.toFixed(4)}) < ${VENT_DROP_HALF_DEPTH.toFixed(4)};
              if ((ladderHatch || ventDrop) && brWorldPosition.y > 6.3 && brWorldPosition.y < 6.7) discard;`);
          };
          material.customProgramCacheKey = () => "backrooms-roof-hatch";
        }
        if (material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshStandardMaterial) materials.push({ material, color: material.color.clone() });
        return material;
      };
      o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
    } });
    return { scene: c, materials };
  }, [scene]);
  const lastLit = useRef<boolean | null>(null);
  useFrame(({ gl }) => {
    gl.domElement.parentElement?.setAttribute("data-scene-ready", "1");
    gl.domElement.parentElement?.setAttribute("data-map-upload-ready", "1");
    gl.domElement.parentElement?.removeAttribute("data-map-fallback");
    const lit = lightsLit(lightState(session.elapsed, session.timeLimit), session.elapsed);
    if (lastLit.current === lit) return;
    lastLit.current = lit;
    for (const { material, color } of clone.materials) material.color.copy(color).multiplyScalar(lit ? 1 : .08);
  });
  return <group name="uploaded-backrooms-map" position={MAP_TRANSFORM.position} scale={MAP_TRANSFORM.scale}><primitive object={clone.scene} /></group>;
}

export function HazmatAvatar({ player }: { player: Player }) {
  return <AnimatedCharacter player={player} />;
}