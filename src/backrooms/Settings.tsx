import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  BACKROOMS_ACTIONS,
  backroomsKeyName,
  defaultBackroomsSettings,
  setBackroomsBind,
  type BackroomsAction,
  type BackroomsSettings,
} from "./controls";

interface Props {
  settings: BackroomsSettings;
  saveError: boolean;
  onChange: (settings: BackroomsSettings) => void;
}

export function BackroomsSettingsPanel({ settings, saveError, onChange }: Props) {
  const [waiting, setWaiting] = useState<BackroomsAction | null>(null);
  const [captureMessage, setCaptureMessage] = useState("");

  useEffect(() => {
    if (!waiting) return;
    const finish = (code: string) => {
      const next = setBackroomsBind(settings, waiting, code);
      if (next === settings) {
        setCaptureMessage(waiting === "punch"
          ? "Punch cannot share a key with another action."
          : "Use a keyboard key that is not assigned to Punch.");
        return;
      }
      onChange(next);
      setWaiting(null);
    };
    const keydown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.code === "Escape") { setWaiting(null); setCaptureMessage(""); }
      else if (/^Digit[1-9]$/.test(event.code)) setCaptureMessage("Number keys 1–9 are reserved for hotbar slots.");
      else if (/^Arrow/.test(event.code)) setCaptureMessage("Arrow keys remain available for movement.");
      else { setCaptureMessage(""); finish(event.code); }
    };
    const mousedown = (event: MouseEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.button > 2) setCaptureMessage("Use the left, middle, or right mouse button.");
      else if (waiting !== "punch") setCaptureMessage("Only Punch can use a mouse button.");
      else { setCaptureMessage(""); finish(`Mouse${event.button}`); }
    };
    const contextmenu = (event: Event) => event.preventDefault();
    const attachMouse = setTimeout(() => addEventListener("mousedown", mousedown, true), 0);
    addEventListener("keydown", keydown, true);
    addEventListener("contextmenu", contextmenu, true);
    return () => {
      clearTimeout(attachMouse);
      removeEventListener("keydown", keydown, true);
      removeEventListener("mousedown", mousedown, true);
      removeEventListener("contextmenu", contextmenu, true);
    };
  }, [onChange, settings, waiting]);

  const updateSensitivity = (sensitivity: number) => onChange({ ...settings, sensitivity });

  return <section aria-label="Backrooms controls and sensitivity" className="mt-3 border border-panel-edge p-3 font-mono">
    <h2 className="mb-3 text-lg text-primary">Controls &amp; sensitivity</h2>
    <div className="max-h-56 space-y-1 overflow-y-auto">
      {BACKROOMS_ACTIONS.map(({ id, label }) => (
        <div key={id} className="flex items-center justify-between gap-2 text-sm">
          <span>{label}</span>
          <Button type="button" variant="outline" aria-label={`Change ${label} keybind`} onClick={() => { setCaptureMessage(""); setWaiting(id); }} className="min-w-28">
            {waiting === id ? "Press key · Esc cancels" : backroomsKeyName(settings.binds[id])}
          </Button>
        </div>
      ))}
    </div>
    <p className="mt-2 text-xs text-muted-foreground">Number keys 1–9 select hotbar slots. Press Escape to cancel key capture.</p>
    {captureMessage && <p role="status" className="mt-1 text-xs text-destructive">{captureMessage}</p>}
    <label htmlFor="backrooms-sensitivity" className="mt-4 flex items-center justify-between gap-3 text-sm">
      <span>Mouse sensitivity</span><output htmlFor="backrooms-sensitivity">{settings.sensitivity.toFixed(2)}×</output>
    </label>
    <input
      id="backrooms-sensitivity"
      type="range"
      min="0.25"
      max="3"
      step="0.05"
      value={settings.sensitivity}
      onChange={(event) => updateSensitivity(Number(event.target.value))}
      className="mt-2 w-full accent-primary"
    />
    <div className="mt-4 flex items-center justify-between gap-3 text-sm">
      <span>Entity 3 jumpscare</span>
      <Button
        type="button"
        variant="outline"
        aria-label={`Entity 3 jumpscare: ${settings.jumpscareEnabled ? "on" : "off"}`}
        aria-pressed={settings.jumpscareEnabled}
        onClick={() => onChange({ ...settings, jumpscareEnabled: !settings.jumpscareEnabled })}
      >
        {settings.jumpscareEnabled ? "On" : "Off"}
      </Button>
    </div>
    <div className="mt-3 flex justify-between gap-2">
      <Button type="button" variant="outline" onClick={() => onChange(defaultBackroomsSettings())}>Reset</Button>
      {saveError && <p role="alert" className="text-sm text-destructive">Could not save settings. They will reset when you leave.</p>}
    </div>
  </section>;
}
