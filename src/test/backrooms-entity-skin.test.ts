import { afterEach, describe, expect, it } from "vitest";
import { applyRoomEntitySkin, clearRoomEntitySkin, getEntitySkinSnapshot, getLocalEntitySkinSnapshot, setLocalEntitySkin } from "@/backrooms/entity-skin";

describe("Backrooms Entity 3 skin selection", () => {
  afterEach(() => {
    clearRoomEntitySkin();
    setLocalEntitySkin(null);
  });

  it("uses a room skin while connected and restores the local choice after leaving", () => {
    const local = { url: "data:image/png;base64,local", animated: false, shareUrl: "data:image/png;base64,local" };
    const shared = { url: "data:image/gif;base64,shared", animated: true, shareUrl: "data:image/gif;base64,shared" };
    setLocalEntitySkin(local);
    applyRoomEntitySkin(shared.url, shared.animated);

    expect(getEntitySkinSnapshot()).toEqual(shared);
    expect(getLocalEntitySkinSnapshot()).toEqual(local);
    clearRoomEntitySkin();
    expect(getEntitySkinSnapshot()).toEqual(local);
  });

  it("allows the room default to hide a local skin until the room ends", () => {
    const local = { url: "data:image/png;base64,local", animated: false, shareUrl: "data:image/png;base64,local" };
    setLocalEntitySkin(local);
    applyRoomEntitySkin(null, false);
    expect(getEntitySkinSnapshot()).toBeNull();
    clearRoomEntitySkin();
    expect(getEntitySkinSnapshot()).toEqual(local);
  });
});
