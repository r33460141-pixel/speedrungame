import { useSyncExternalStore } from "react";

export interface EntitySkin { url: string; animated: boolean; shareUrl: string | null }

let localSkin: EntitySkin | null = null;
let roomSkin: EntitySkin | null | undefined;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function getEntitySkinSnapshot() {
  return roomSkin === undefined ? localSkin : roomSkin;
}

export function getLocalEntitySkinSnapshot() {
  return localSkin;
}

export function subscribeEntitySkin(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useEntitySkin() {
  return useSyncExternalStore(subscribeEntitySkin, getEntitySkinSnapshot, () => null);
}

export function useLocalEntitySkin() {
  return useSyncExternalStore(subscribeEntitySkin, getLocalEntitySkinSnapshot, () => null);
}

export function setLocalEntitySkin(skin: EntitySkin | null) {
  if (localSkin?.url.startsWith("blob:") && localSkin.url !== skin?.url) URL.revokeObjectURL(localSkin.url);
  localSkin = skin;
  notify();
}

export function applyRoomEntitySkin(url: string | null, animated: boolean) {
  roomSkin = url ? { url, animated, shareUrl: url } : null;
  notify();
}

export function clearRoomEntitySkin() {
  if (roomSkin === undefined) return;
  roomSkin = undefined;
  notify();
}

export function drawEntitySkin(context: CanvasRenderingContext2D, image: HTMLImageElement) {
  const size = 512, scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
}
