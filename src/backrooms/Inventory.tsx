import { useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { itemCount, itemName, HOTBAR_SIZE, type ItemKind } from "./inventory";
import { type Session } from "./rules";
import { ItemArtwork } from "./ItemArtwork";

interface Props {
  session: Session; slots: (ItemKind | null)[]; selected: number; selectedName: string;
  onSelect: (index: number) => void; onSwap: (from: number, to: number) => void;
  onClose: () => void; open: boolean;
}
export function InventoryHud({ session: s, slots, selected, selectedName, onSelect, onSwap, onClose, open }: Props) {
  const dragged = useRef<number | null>(null);
  const slot = (kind: ItemKind | null, index: number, draggable = false) => {
    const count = kind ? itemCount(s, kind) : 0;
    const name = kind && count > 0 ? itemName(s, kind) : "Empty";
    return <Button key={index} variant="ghost" aria-label={`${name} · slot ${index % HOTBAR_SIZE + 1}`}
      title={kind && count > 0 ? `${name}${count > 1 ? ` · ${count}` : ""}` : "Empty slot"}
      aria-pressed={index === selected} className={`br-slot ${index === selected ? "br-slot-selected" : ""}`}
      draggable={draggable && count > 0}
      onDragStart={(e) => { dragged.current = index; e.dataTransfer.setData("text/plain", String(index)); }}
      onDragOver={e => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (dragged.current !== null) onSwap(dragged.current, index); dragged.current = null; }}
      onClick={() => { if (index < HOTBAR_SIZE) onSelect(index); }}>
      {kind && count > 0 && kind !== "fists" && <ItemArtwork kind={kind} />}
      {!open && kind && count > 0 && kind !== "fists" && <span className="br-stack">{count}</span>}
      {!open && index === selected && selectedName && <span role="status" className="pointer-events-none absolute -top-8 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap border border-panel-edge bg-hud/90 px-2 py-1 font-mono text-xs text-foreground">
        {selectedName}
      </span>}
    </Button>;
  };
  return <>
    <nav aria-label="Hotbar" className="br-hotbar pointer-events-auto absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      {slots.slice(0, HOTBAR_SIZE).map((kind, i) => slot(kind, i))}
    </nav>
    {open && <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-hud/75 p-3">
      <section role="dialog" aria-modal="true" aria-label="Inventory" className="br-inventory my-auto w-full max-w-md font-mono">
        <Button className="br-inventory-close" variant="ghost" size="icon" aria-label="Close inventory" onClick={onClose}><X /></Button>
        <div className="br-inventory-grid ">{slots.slice(HOTBAR_SIZE).map((kind, i) => slot(kind, i + HOTBAR_SIZE, true))}</div>
        <div className="br-inventory-grid ">{slots.slice(0, HOTBAR_SIZE).map((kind, i) => slot(kind, i, true))}</div>
      </section>
    </div>}
  </>;
}