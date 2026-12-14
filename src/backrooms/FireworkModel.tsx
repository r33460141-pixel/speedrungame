import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import fireworkModelUrl from "@/assets/models/stick_of_dynamite_-_low_poly.glb?url";

export { fireworkModelUrl };

export function prepareFireworkModel(scene: THREE.Object3D, size: number, layer = 0) {
  const clone = scene.clone(true);
  clone.updateMatrixWorld(true);
  clone.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const bounds = new THREE.Box3().setFromObject(object), dimensions = bounds.getSize(new THREE.Vector3()).toArray().sort((a, b) => a - b);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const namedLine = /line|wire/i.test(object.name);
    const darkThinMesh = materials.some(material => {
      const colored = material as THREE.Material & { color?: THREE.Color };
      return !!colored.color && colored.color.getHSL({ h: 0, s: 0, l: 0 }).l < .08;
    }) && (dimensions[0] ?? 0) < (dimensions[2] ?? 0) * .06 && (dimensions[1] ?? 0) < (dimensions[2] ?? 0) * .35;
    if (namedLine || darkThinMesh) { object.visible = false; return; }
    object.layers.set(layer);
    object.frustumCulled = false;
  });
  clone.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(clone), dimensions = bounds.getSize(new THREE.Vector3());
  const scale = size / Math.max(dimensions.x, dimensions.y, dimensions.z, .001);
  const center = bounds.getCenter(new THREE.Vector3());
  const wrapper = new THREE.Group();
  wrapper.add(clone);
  wrapper.scale.setScalar(scale);
  wrapper.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  return wrapper;
}

export function FireworkModel({ size, layer = 0 }: { size: number; layer?: number }) {
  const { scene } = useGLTF(fireworkModelUrl);
  const model = useMemo(() => prepareFireworkModel(scene, size, layer), [scene, size, layer]);
  return <primitive object={model} dispose={null} />;
}
