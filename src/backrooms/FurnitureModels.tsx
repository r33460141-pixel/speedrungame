import { useLayoutEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import deskAsset from "@/assets/models/supplied-desk.glb.asset.json";
import lockerAsset from "@/assets/models/locker-upload.glb.asset.json";
import keyAsset from "@/assets/models/vent-key.glb.asset.json";
import { TABLE_PARTS, drawerParts, DRAWER_X, DRAWER_Y } from "./furniture";
import { KEY_LENGTH, LOCKER_SLIT_HEIGHTS, LOCKER_SLIT_HALF_WIDTH, LOCKER_SLIT_HALF_HEIGHT, LOCKER_FRONT_DEPTH } from "./prop-details";
import { shineKeyMaterial } from "./materials";

export { deskAsset, lockerAsset, keyAsset };

function Ready({ name }: { name: string }) {
  useLayoutEffect(() => {
    const canvas = document.querySelector("canvas");
    canvas?.setAttribute(`data-${name}-upload-ready`, "1");
  }, [name]);
  return null;
}

// Keep the desk's shared collision geometry and drawer motion; only swap its finish.
export function UploadedDesk({ open }: { open: boolean }) {
  const { scene } = useGLTF(deskAsset.url);
  const material = useMemo(() => {
    let found: THREE.Material | undefined;
    scene.traverse(object => {
      if (object instanceof THREE.Mesh && !found) found = Array.isArray(object.material) ? object.material[0] : object.material;
    });
    return found;
  }, [scene]);
  if (!material) return null;
  return <group>
    {[...TABLE_PARTS, ...drawerParts(open)].map((part, i) => <mesh key={i} position={part.at} material={material}><boxGeometry args={part.size} /></mesh>)}
    <mesh position={[DRAWER_X, DRAWER_Y, open ? 1.04 : .49]} material={material}><boxGeometry args={[.22, .045, .035]} /></mesh>
    <Ready name="desk" />
  </group>;
}

export function UploadedProp({ kind }: { kind: "locker" | "key" }) {
  const { scene } = useGLTF(kind === "locker" ? lockerAsset.url : keyAsset.url);
  const model = useMemo(() => {
    const clone = scene.clone(true);
    const holder = new THREE.Group();
    holder.add(clone);
    if (kind === "key") clone.rotation.z = Math.PI / 2;
    else clone.rotation.y = -Math.PI / 2;
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    if (kind === "locker") holder.scale.set(.9 / Math.max(size.x, .001), 2.5 / Math.max(size.y, .001), .65 / Math.max(size.z, .001));
    else holder.scale.setScalar(KEY_LENGTH / Math.max(size.x, size.y, size.z, .001));
    holder.position.set(-center.x * holder.scale.x, (kind === "locker" ? -box.min.y : -center.y) * holder.scale.y, -center.z * holder.scale.z);
    holder.updateMatrixWorld(true);
    clone.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true; object.receiveShadow = true;
      if (kind === "key") {
        object.material = Array.isArray(object.material)
          ? object.material.map(shineKeyMaterial)
          : shineKeyMaterial(object.material);
        return;
      }
      if (kind !== "locker") return;
      // Cut real viewing apertures in the supplied door, not dark painted stripes.
      // Coordinates are baked only into a cloned attribute; cached artwork stays intact.
      object.geometry = object.geometry.clone();
      const vertices = object.geometry.getAttribute("position");
      const positions = new Float32Array(vertices.count * 3);
      const point = new THREE.Vector3();
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(object.matrixWorld);
        point.toArray(positions, i * 3);
      }
      object.geometry.setAttribute("lockerPosition", new THREE.BufferAttribute(positions, 3));
      const cutMaterial = (original: THREE.Material) => {
        const material = original.clone();
        material.side = THREE.DoubleSide;
        material.onBeforeCompile = shader => {
          shader.uniforms["slitHeights"] = { value: new THREE.Vector3(...LOCKER_SLIT_HEIGHTS) };
          shader.uniforms["slitSize"] = { value: new THREE.Vector3(LOCKER_SLIT_HALF_WIDTH, LOCKER_SLIT_HALF_HEIGHT, LOCKER_FRONT_DEPTH) };
          shader.vertexShader = "attribute vec3 lockerPosition; varying vec3 vLockerPosition;\n" + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvLockerPosition = lockerPosition;");
          shader.fragmentShader = "varying vec3 vLockerPosition; uniform vec3 slitHeights; uniform vec3 slitSize;\n" + shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
            vec3 slitDistance = abs(vec3(vLockerPosition.y) - slitHeights);
            if (abs(vLockerPosition.x) < slitSize.x && vLockerPosition.z > slitSize.z &&
              min(slitDistance.x, min(slitDistance.y, slitDistance.z)) < slitSize.y) discard;`);
        };
        material.customProgramCacheKey = () => "locker-three-viewing-slits";
        return material;
      };
      object.material = Array.isArray(object.material) ? object.material.map(cutMaterial) : cutMaterial(object.material);
    });
    return holder;
  }, [scene, kind]);
  return <><primitive object={model} dispose={null} /><Ready name={kind} /></>;
}