import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { drawEntitySkin, setLocalEntitySkin, useLocalEntitySkin } from "./entity-skin";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_SHARED_GIF_BYTES = 600_000;
const MAX_SHARED_DATA_URL_LENGTH = 850_000;

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error("Could not prepare this image for sharing."));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read this image for sharing."));
    reader.readAsDataURL(file);
  });
}

async function prepareSharedImage(file: File, image: HTMLImageElement, animated: boolean) {
  if (animated) return file.size <= MAX_SHARED_GIF_BYTES ? readAsDataUrl(file) : null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare this image for sharing.");
  drawEntitySkin(context, image);
  const dataUrl = canvas.toDataURL("image/webp", .82);
  return dataUrl.length <= MAX_SHARED_DATA_URL_LENGTH ? dataUrl : null;
}

export function EntitySkinUpload() {
  const skin = useLocalEntitySkin();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const pendingUrl = useRef<string | null>(null);

  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const currentSequence = ++sequence.current;
    if (pendingUrl.current) URL.revokeObjectURL(pendingUrl.current);
    pendingUrl.current = null;
    if (!file.type.startsWith("image/")) { setError("Choose an image or GIF file."); return; }
    if (file.size > MAX_UPLOAD_BYTES) { setError("Choose an image smaller than 10 MB."); return; }
    const url = URL.createObjectURL(file);
    pendingUrl.current = url;
    const image = new Image();
    image.onload = () => {
      void (async () => {
        let shareUrl: string | null;
        try {
          shareUrl = await prepareSharedImage(file, image, file.type === "image/gif");
        } catch (cause) {
          if (currentSequence !== sequence.current) { URL.revokeObjectURL(url); return; }
          pendingUrl.current = null;
          setLocalEntitySkin({ url, animated: file.type === "image/gif", shareUrl: null });
          setError(cause instanceof Error
            ? `Image loaded locally, but could not be prepared for sharing: ${cause.message}`
            : "Image loaded locally, but could not be prepared for sharing.");
          return;
        }
        if (currentSequence !== sequence.current) { URL.revokeObjectURL(url); return; }
        pendingUrl.current = null;
        setLocalEntitySkin({ url, animated: file.type === "image/gif", shareUrl });
        setError("");
      })();
    };
    image.onerror = () => {
      if (pendingUrl.current === url) pendingUrl.current = null;
      URL.revokeObjectURL(url);
      if (currentSequence === sequence.current) setError("That image could not be opened.");
    };
    image.src = url;
  };

  useEffect(() => () => {
    sequence.current++;
    if (pendingUrl.current) URL.revokeObjectURL(pendingUrl.current);
  }, []);

  return <section aria-label="Entity 3 appearance" className="w-full max-w-xl border-t border-panel-edge py-2 font-mono">
    <h2 className="text-sm text-primary">Entity 3 appearance</h2>
    <p className="mt-1 text-xs text-muted-foreground">Choose an image or GIF for Backrooms. In shared rooms, your selected skin is shown to the group. Static images are optimized for sharing; animated GIFs must be 600 KB or smaller. Your choice resets when you refresh.</p>
    <input ref={input} type="file" accept="image/*" aria-label="Choose an image or GIF for Entity 3" className="sr-only" onChange={upload} />
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>{skin ? "Change image/GIF" : "Upload image/GIF"}</Button>
      {skin && <Button type="button" size="sm" variant="outline" onClick={() => { setLocalEntitySkin(null); setError(""); }}>Restore default</Button>}
      {skin && <span role="status" className="text-xs text-muted-foreground">{skin.shareUrl ? "Ready to share in multiplayer" : "This file will only appear on this device in multiplayer"}</span>}
    </div>
    {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
  </section>;
}
