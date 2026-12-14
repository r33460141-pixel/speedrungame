export const BACKROOMS_ACTIONS = [
  { id: "forward", label: "Move forward" },
  { id: "back", label: "Move back" },
  { id: "left", label: "Move left" },
  { id: "right", label: "Move right" },
  { id: "jump", label: "Jump" },
  { id: "sprint", label: "Sprint" },
  { id: "crouch", label: "Crouch" },
  { id: "interact", label: "Use / interact" },
  { id: "inventory", label: "Inventory" },
  { id: "punch", label: "Punch" },
  { id: "fullscreen", label: "Fullscreen" },
] as const;

export type BackroomsAction = typeof BACKROOMS_ACTIONS[number]["id"];
export type BackroomsBindings = Record<BackroomsAction, string>;

export interface BackroomsSettings {
  binds: BackroomsBindings;
  sensitivity: number;
  jumpscareEnabled: boolean;
}

export const DEFAULT_BACKROOMS_SETTINGS: BackroomsSettings = {
  binds: {
    forward: "KeyW",
    back: "KeyS",
    left: "KeyA",
    right: "KeyD",
    jump: "Space",
    sprint: "ShiftLeft",
    crouch: "KeyC",
    interact: "KeyQ",
    inventory: "KeyE",
    punch: "Mouse0",
    fullscreen: "KeyF",
  },
  sensitivity: 1,
  jumpscareEnabled: true,
};

const STORAGE_KEY = "backrooms-controls";

export function defaultBackroomsSettings(): BackroomsSettings {
  return { ...DEFAULT_BACKROOMS_SETTINGS, binds: { ...DEFAULT_BACKROOMS_SETTINGS.binds } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function loadBackroomsSettings(): BackroomsSettings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!isRecord(stored)) return defaultBackroomsSettings();

    const binds = { ...DEFAULT_BACKROOMS_SETTINGS.binds };
    if (isRecord(stored.binds)) {
      for (const { id } of BACKROOMS_ACTIONS) {
        const code = stored.binds[id];
        if (typeof code === "string" && code.length > 0 && code !== "Escape") binds[id] = code;
      }
    }

    const sensitivity = stored.sensitivity;
    return {
      binds,
      sensitivity: typeof sensitivity === "number" && Number.isFinite(sensitivity) && sensitivity >= 0.25 && sensitivity <= 3
        ? sensitivity
        : DEFAULT_BACKROOMS_SETTINGS.sensitivity,
      jumpscareEnabled: typeof stored.jumpscareEnabled === "boolean"
        ? stored.jumpscareEnabled
        : DEFAULT_BACKROOMS_SETTINGS.jumpscareEnabled,
    };
  } catch {
    return defaultBackroomsSettings();
  }
}

export function saveBackroomsSettings(settings: BackroomsSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function setBackroomsBind(settings: BackroomsSettings, action: BackroomsAction, code: string): BackroomsSettings {
  if (!code || code === "Escape" || /^Digit[1-9]$/.test(code) || /^Arrow/.test(code)) return settings;
  if (code.startsWith("Mouse") && !/^Mouse[0-2]$/.test(code)) return settings;
  if (action !== "punch" && code.startsWith("Mouse")) return settings;
  if (BACKROOMS_ACTIONS.some(({ id }) => id !== action && settings.binds[id] === code && (action === "punch" || id === "punch"))) return settings;
  const binds = { ...settings.binds };
  const previous = binds[action];
  for (const { id } of BACKROOMS_ACTIONS) {
    if (id !== action && binds[id] === code) binds[id] = previous;
  }
  binds[action] = code;
  return { ...settings, binds };
}

export function backroomsKeyName(code: string) {
  if (code.startsWith("Mouse")) {
    return { Mouse0: "Left click", Mouse1: "Middle click", Mouse2: "Right click" }[code as "Mouse0" | "Mouse1" | "Mouse2"] ?? code;
  }
  return code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Arrow/, "").replace(/(Left|Right)$/, " $1").trim();
}
