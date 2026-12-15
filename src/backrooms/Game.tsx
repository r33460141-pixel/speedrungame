import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Expand, Play, RotateCcw, Copy, Check, LogOut } from "lucide-react";
import { BackroomsCanvas, type EntitySkin, type Live } from "./Scene";
import {
  getLevel, applyClaim, applySnapshot, claim, createFirework, createSession, interact, LEVELS, LEVEL_IDS, completionScreen,
  nearby, nearThing, nextObjective, snapshot, stepSession, shouldShowEntity3Jumpscare,
  playerIsStunned, PITWALL_TRAP_BONUS_POINTS, type GameEvent,
} from "./rules";
import {
  BackroomsRoom, makeRoomCode, normalizeRoomCode, OFFLINE_VIEW, ROOM_CODE_LENGTH,
  type NetworkView,
} from "./network";
import { audioLevel, gameSound, unlockAudio } from "./sound";
import { isTypingTarget } from "./input";
import { InventoryHud } from "./Inventory";
import { INITIAL_HOTBAR, cycleSlot, hotbarIndex, itemCount, itemName, swapSlots } from "./inventory";
import { BackroomsSettingsPanel } from "./Settings";
import {
  backroomsKeyName, loadBackroomsSettings, saveBackroomsSettings, type BackroomsSettings,
} from "./controls";
import entity3Jumpscare from "@/assets/models/Screenshot 2026-12-13 at 11.43.22 PM.png?url";
import { countdownSeconds, DEFAULT_TIME_LIMIT } from "./timer";
import { loadBoard, saveEntry, parsePrediction, estimationDelta, type Entry } from "@/game/leaderboard";
import { AccuracyBoard, PredictionInput } from "@/game/Estimation";
import { formatTime } from "@/game/rules";
import { parseTime } from "@/game/time";
import { createReflection, type ActivityBreakdown } from "./reflection";

const REFLECTION_COLORS = ["bg-primary", "bg-secondary", "bg-destructive"];
const inputClass = "min-w-0 border border-panel-edge bg-hud px-3 py-2 font-mono text-xl text-foreground outline-none placeholder:text-muted-foreground focus:border-primary";
const formatDurationInput = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const worldSignature = (s: ReturnType<typeof createSession>) => JSON.stringify([s.collected, s.opened, s.rungsPlaced, s.repaired, s.climbed, !!s.climbing, s.kills, s.inv.fireworks, s.projectiles.map(p => p.id), s.explosions.map(e => e.id), s.pitwallTrapOwner, s.complete, s.failed]);
type RunState = {
  estimateMs: number;
  startedElapsed: number;
  lastElapsed: number;
  activity: ActivityBreakdown;
  visited: Set<string>;
  lastTile: string;
};
const formatDurationShort = (seconds: number) => {
  const value = Math.round(Math.abs(seconds));
  return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${String(value % 60).padStart(2, "0")}s`;
};
const formatSignedDuration = (seconds: number) => `${seconds > 0 ? "+" : seconds < 0 ? "-" : ""}${formatDurationShort(seconds)}`;

export function BackroomsGame() {
  const seed = useRef(Math.floor(Math.random() * 1000000));
  const [initialLive] = useState<Live>(() => ({ session: createSession(0, seed.current), controls: { forward: 0, strafe: 0, yaw: 0, sprint: false, jump: false, crouch: false }, pitch: 0, paused: true, use: false, touchX: 0, touchY: 0, touchJump: false, unarmed: true, heldItem: "fists", fireworkThrow: 0 }));
  const live = useRef(initialLive);
  const root = useRef<HTMLDivElement>(null), keys = useRef(new Set<string>());
  const roomRef = useRef<BackroomsRoom | null>(null), screenRef = useRef("brief"), playerNameRef = useRef("Explorer");
  const scareTimer = useRef<ReturnType<typeof setTimeout> | null>(null), claimTick = useRef(0), lastWorld = useRef("");
  const [revision, bump] = useState(0), [screen, setScreen] = useState<"brief" | "playing" | "paused" | "dead" | "timeout" | "escaped" | "finished">("brief");
  const [snapshotState, setSnapshotState] = useState({ elapsed: 0, timeLimit: DEFAULT_TIME_LIMIT }), [message, setMessage] = useState("");
  const [timeLimitInput, setTimeLimitInput] = useState(formatDurationInput(DEFAULT_TIME_LIMIT));
  const [prediction, setPrediction] = useState("");
  const predictionRef = useRef(prediction); predictionRef.current = prediction;
  const run = useRef<RunState | null>(null);
  const resultRef = useRef<Entry | null>(null);
  const [result, setResult] = useState<Entry | null>(null), [board, setBoard] = useState<Entry[] | null>(null), [saved, setSaved] = useState(false);
  const [reflection, setReflection] = useState<ReturnType<typeof createReflection> | null>(null);
  const predictedMs = parsePrediction(prediction);
  const timeLimitMs = parseTime(timeLimitInput);
  const validTimeLimit = timeLimitMs !== null;
  const [netView, setNetView] = useState<NetworkView>({ ...OFFLINE_VIEW });
  const netViewRef = useRef(netView); netViewRef.current = netView; screenRef.current = screen;
  const [playerName, setPlayerName] = useState("Explorer"), [joinCode, setJoinCode] = useState("");
  playerNameRef.current = playerName;
  const [scare, setScare] = useState(false), [copied, setCopied] = useState(false);
  const [playerStunned, setPlayerStunned] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [entitySkin, setEntitySkin] = useState<EntitySkin | null>(null);
  const [entitySkinError, setEntitySkinError] = useState("");
  const entitySkinInput = useRef<HTMLInputElement>(null);
  const entitySkinUrl = useRef<string | null>(null), pendingSkinUrl = useRef<string | null>(null);
  const skinUploadSequence = useRef(0);
  const [settings, setSettings] = useState(loadBackroomsSettings);
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const [settingsSaveError, setSettingsSaveError] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const inventoryRef = useRef(false); inventoryRef.current = inventoryOpen;
  const [slots, setSlots] = useState(() => [...INITIAL_HOTBAR, ...Array<null>(27).fill(null)]);
  const slotsRef = useRef(slots); slotsRef.current = slots;
  const [selected, setSelected] = useState(0);
  const [selectedItemName, setSelectedItemName] = useState("");
  const selectedItemNameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedRef = useRef(0);
  const selectSlot = (index: number, announce = true) => {
    selectedRef.current = index; setSelected(index);
    const kind = slotsRef.current[index] ?? null;
    live.current.heldItem = kind;
    live.current.unarmed = true; live.current.aiming = false;
    if (selectedItemNameTimer.current) clearTimeout(selectedItemNameTimer.current);
    const name = announce && kind && itemCount(live.current.session, kind) > 0 ? itemName(live.current.session, kind) : "";
    setSelectedItemName(name);
    selectedItemNameTimer.current = name ? setTimeout(() => {
      selectedItemNameTimer.current = null;
      setSelectedItemName("");
    }, 1000) : null;
  };
  const updateSettings = useCallback((next: BackroomsSettings) => {
    settingsRef.current = next;
    setSettings(next);
    setSettingsSaveError(!saveBackroomsSettings(next));
  }, []);
  const moveSlot = (from: number, to: number) => {
    const next = swapSlots(slotsRef.current, from, to); slotsRef.current = next; setSlots(next); selectSlot(selectedRef.current);
  };
  const fullscreenTransition = useRef(0);
  const s = live.current.session, level = getLevel(s.index);
  const networked = netView.status === "host" || netView.status === "guest";
  const isHost = netView.status === "host";
  const isNetworked = () => netViewRef.current.status === "host" || netViewRef.current.status === "guest";

  const release = () => {
    live.current.paused = !isNetworked(); keys.current.clear();
    live.current.controls.forward = live.current.controls.strafe = 0;
    live.current.controls.sprint = live.current.controls.jump = false;
    live.current.touchX = live.current.touchY = 0; live.current.touchJump = false;
    if (document.pointerLockElement) document.exitPointerLock();
  };
  const requestLock = () => {
    if (!matchMedia("(pointer: fine)").matches) return;
    const canvas = root.current?.querySelector("canvas");
    if (!canvas || document.pointerLockElement === canvas) return;
    try { const result = canvas.requestPointerLock(); if (result) void result.catch(() => setMessage("Click the scene to capture the mouse")); } catch { setMessage("Click the scene to capture the mouse"); }
  };
  const toggleFullscreen = async () => {
    const resume = screenRef.current === "playing";
    fullscreenTransition.current = Date.now() + 1500;
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await root.current?.requestFullscreen(); } catch { setMessage("Fullscreen is unavailable in this browser"); }
    if (resume) { live.current.paused = false; setScreen("playing"); screenRef.current = "playing"; requestLock(); }
  };
  const start = () => {
    if (netViewRef.current.status === "guest" && !netViewRef.current.hostFound) return;
    if (screenRef.current === "brief") {
      const estimateMs = parsePrediction(predictionRef.current);
      if (estimateMs === null) return;
      const current = live.current.session, tile = `${Math.floor(current.body.x)},${Math.floor(current.body.z)}`;
      run.current = {
        estimateMs, startedElapsed: current.elapsed, lastElapsed: current.elapsed,
        activity: { exploration: 0, puzzle: 0, backtracking: 0 },
        visited: new Set([tile]), lastTile: tile,
      };
    }
    setInventoryOpen(false); inventoryRef.current = false;
    setSettingsOpen(false);
    live.current.paused = false; setScreen("playing"); screenRef.current = "playing";
    unlockAudio(); requestLock();
  };
  const resetSession = (index: number, nextSeed: number, host: boolean, automatic = false) => {
    if (!automatic) release();
    keys.current.clear(); setScare(false); setPlayerStunned(false); selectSlot(0, false); setInventoryOpen(false); inventoryRef.current = false; live.current.aiming = false;
    run.current = null; resultRef.current = null; setResult(null); setReflection(null); setSaved(false); setBoard(null); setPrediction(""); predictionRef.current = "";
    const next = createSession(index, nextSeed, live.current.session.timeLimit); next.host = host;
    if (host) setTimeLimitInput(formatDurationInput(next.timeLimit));
    next.me.id = roomRef.current?.id ?? "local"; next.me.name = host && !roomRef.current ? "You" : playerNameRef.current;
    live.current.session = next; live.current.controls.yaw = index === 0 ? 0 : Math.PI; live.current.pitch = 0; live.current.paused = true;
    lastWorld.current = worldSignature(next);
    setSnapshotState({ elapsed: 0, timeLimit: next.timeLimit }); setMessage(""); bump((n) => n + 1);
    setScreen("brief"); screenRef.current = "brief";
    if (automatic) gameSound("vent");
  };
  const loadLevel = (index: number, automatic = false) => {
    const nextSeed = Math.floor(Math.random() * 1000000), host = netViewRef.current.status === "host";
    if (host) roomRef.current?.sendLevel(index, nextSeed);
    resetSession(index, nextSeed, host || !isNetworked(), automatic);
  };
  const leaveRoom = () => {
    roomRef.current?.leave(); netViewRef.current = { ...OFFLINE_VIEW }; setNetView({ ...OFFLINE_VIEW });
    resetSession(live.current.session.index, Math.floor(Math.random() * 1000000), true);
  };
  const use = () => {
    const current = live.current.session, text = interact(current);
    if (text) {
      gameSound(text.includes("ladder") || text.includes("vent") ? "vent" : current.hide ? "search" : "pickup");
      setMessage(text); if (!current.host) roomRef.current?.sendClaim(claim(current)); bump((n) => n + 1);
    }
  };
  const trackActivity = (current: ReturnType<typeof createSession>, activeRun: RunState) => {
    const elapsed = Math.max(activeRun.lastElapsed, current.elapsed);
    const delta = elapsed - activeRun.lastElapsed;
    activeRun.lastElapsed = elapsed;
    if (delta <= 0) return;
    const tile = `${Math.floor(current.body.x)},${Math.floor(current.body.z)}`;
    const changedTile = tile !== activeRun.lastTile;
    const revisiting = changedTile && activeRun.visited.has(tile);
    if (current.hide || (current.me.moving && revisiting)) activeRun.activity.backtracking += delta;
    else if (!current.me.moving && (nearby(current) || nearThing(current))) activeRun.activity.puzzle += delta;
    else activeRun.activity.exploration += delta;
    if (current.me.moving && changedTile) {
      activeRun.visited.add(tile);
      activeRun.lastTile = tile;
    }
  };
  const end = () => {
    const current = live.current.session;
    if (!current.dead && !current.complete && !current.failed) return;
    const reflectionEligible = !current.dead && (current.complete || current.failed);
    if (reflectionEligible && run.current) {
      trackActivity(current, run.current);
      const earnedPitwallTrap = current.pitwallTrapOwner === current.me.id;
      const entry: Entry = {
        name: playerNameRef.current.trim() || "Explorer",
        estimateMs: run.current.estimateMs,
        timeMs: Math.max(0, current.elapsed - run.current.startedElapsed) * 1000,
        at: Date.now(),
        ...(earnedPitwallTrap ? { bonusPoints: PITWALL_TRAP_BONUS_POINTS } : {}),
      };
      setReflection(createReflection(run.current.activity, run.current.estimateMs));
      if (!resultRef.current) {
        resultRef.current = entry; setResult(entry);
      }
    }
    if (isNetworked()) {
      keys.current.clear(); live.current.controls.forward = live.current.controls.strafe = 0; live.current.paused = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } else release();
    if (current.dead) {
      const entity3Kill = shouldShowEntity3Jumpscare(current);
      if (!entity3Kill || settingsRef.current.jumpscareEnabled) {
        setScare(true); gameSound("scare");
        if (scareTimer.current) clearTimeout(scareTimer.current);
        scareTimer.current = setTimeout(() => setScare(false), entity3Kill ? 2000 : 2200);
      }
    }
    if (current.complete && !current.host) roomRef.current?.sendClaim(claim(current));
    setInventoryOpen(false); inventoryRef.current = false;
    const next = completionScreen(current);
    setScreen(next); screenRef.current = next; bump((n) => n + 1);
  };
  const endRef = useRef(end); endRef.current = end;

  const handleEvent = (event: GameEvent, broadcast: boolean) => {
    const current = live.current.session, room = roomRef.current;
    if (broadcast) room?.sendEffect(event);
    if (event.type === "firework-thrown") {
      if (!current.projectiles.some(projectile => projectile.id === event.projectile.id)) {
        current.projectiles.push({ ...event.projectile });
        bump(n => n + 1);
      }
    }
    if (event.type === "firework-exploded") {
      current.projectiles = current.projectiles.filter(projectile => projectile.id !== event.id);
      if (!current.explosions.some(effect => effect.id === event.id)) {
        current.explosions.push({ id: event.id, x: event.x, y: event.y, z: event.z, age: 0 });
        bump(n => n + 1);
      }
      gameSound("noise");
    }
    if (event.type === "pitwall-trap") {
      setMessage(event.owner === current.me.id
        ? `You earned ${PITWALL_TRAP_BONUS_POINTS} bonus points on the leaderboard`
        : "The horror character followed a firework into a pitfall");
    }
    if (event.type === "player-stunned" && event.id === current.me.id && event.shooter !== current.me.id) {
      current.playerStunUntil = Math.max(current.playerStunUntil, Date.now() + 5000);
      current.body.vx = current.body.vz = 0;
      current.me.moving = current.me.sprint = false;
      setPlayerStunned(true); setMessage("A firework stunned you");
    }
    if (event.type === "noise") { gameSound("noise"); setMessage("Something scrapes beyond the walls"); }
    if (event.type === "scare") {
      if (current.dead) return;
      gameSound("scare"); setMessage("A shape vanishes at the corner");
    }
    if (event.type === "spawn") { gameSound("spawn"); setMessage("The lights have let something in"); }
    if (event.type === "found" && event.id === current.me.id) setMessage("It found you. Watch it look down…");
    if (event.type === "missed" && event.id === current.me.id) setMessage("It passed your desk. Stay crouched");
    if (event.type === "kill") {
      const who = current.me.id === event.id ? "You were" : `${current.others.find((p) => p.id === event.id)?.name ?? "Someone"} was`;
      const localEntity3Kill = current.me.id === event.id && shouldShowEntity3Jumpscare(current);
      setMessage(`${who} taken`);
      if (!localEntity3Kill || settingsRef.current.jumpscareEnabled) gameSound("scare");
    }
  };

  const fire = () => {
    const current = live.current.session;
    if (live.current.paused || inventoryRef.current || screenRef.current !== "playing" || playerIsStunned(current)) return;
    const held = slotsRef.current[selectedRef.current];
    if (held === "firework") {
      if (current.inv.fireworks <= 0) return;
      const request = { kind: "firework" as const, shooter: current.me.id, index: current.index, seed: current.seed, yaw: live.current.controls.yaw, pitch: live.current.pitch };
      if (current.host) {
        const projectile = createFirework(current, current.me.id, request.yaw, request.pitch);
        if (!projectile) return;
        live.current.fireworkThrow = (live.current.fireworkThrow ?? 0) + 1;
        handleEvent({ type: "firework-thrown", projectile }, true);
      } else {
        current.inv.fireworks--;
        live.current.fireworkThrow = (live.current.fireworkThrow ?? 0) + 1;
        roomRef.current?.sendAction(request);
      }
      gameSound("search"); bump(n => n + 1);
      return;
    }
    if (held && held !== "fists") return;
    live.current.punch = (live.current.punch ?? 0) + 1;
    gameSound("search");
  };
  const toggleInventory = () => {
    if (screenRef.current !== "playing") return;
    const next = !inventoryRef.current; inventoryRef.current = next; setInventoryOpen(next);
    keys.current.clear(); live.current.controls.forward = live.current.controls.strafe = 0;
    if (next) { if (document.pointerLockElement) document.exitPointerLock(); } else requestLock();
  };
  const syncControls = () => {
    const c = live.current.controls, k = keys.current, binds = settingsRef.current.binds;
    const typing = inventoryRef.current || isTypingTarget(document.activeElement) || screenRef.current !== "playing";
    c.forward = typing ? 0 : Number(k.has(binds.forward) || k.has("ArrowUp")) - Number(k.has(binds.back) || k.has("ArrowDown")) + live.current.touchY;
    c.strafe = typing ? 0 : Number(k.has(binds.right) || k.has("ArrowRight")) - Number(k.has(binds.left) || k.has("ArrowLeft")) + live.current.touchX;
    c.sprint = !typing && (k.has(binds.sprint) || (binds.sprint === "ShiftLeft" && k.has("ShiftRight")));
    c.jump = !typing && (k.has(binds.jump) || !!live.current.touchJump); c.crouch = !typing && k.has(binds.crouch);
  };
  const hostRoom = async () => {
    const room = roomRef.current; if (!room) return;
    const current = live.current.session, code = makeRoomCode();
    if (!await room.host(code, playerName, current.index, current.seed)) return;
    current.host = true; current.me.id = room.id; current.me.name = playerNameRef.current;
    start();
  };
  const joinRoom = async () => {
    const room = roomRef.current, code = normalizeRoomCode(joinCode); if (!room || code.length !== ROOM_CODE_LENGTH) return;
    setJoinCode(code); await room.join(code, playerName);
  };

  useEffect(() => {
    const room = new BackroomsRoom({
      onView: (view) => { netViewRef.current = view; setNetView(view); },
      onPlayers: (players) => { live.current.session.others = players; },
      onHost: ({ index, seed: hostSeed }) => {
        const current = live.current.session;
        if (current.index !== index || current.seed !== hostSeed || current.host) resetSession(index, hostSeed, false, current.index !== index && ["playing", "escaped", "paused", "dead", "timeout"].includes(screenRef.current));
        setMessage("Room found. Enter when you are ready");
      },
      onHostGone: () => { live.current.paused = true; setScreen("brief"); screenRef.current = "brief"; },
      onSnapshot: (value) => {
        const current = live.current.session; if (current.host || !applySnapshot(current, value)) return;
        setSnapshotState({ elapsed: current.elapsed, timeLimit: current.timeLimit });
        const signature = worldSignature(current);
        if (signature !== lastWorld.current) { lastWorld.current = signature; bump((n) => n + 1); }
      },
      onClaim: (value) => {
        const current = live.current.session; if (!current.host) return;
        applyClaim(current, value); bump((n) => n + 1);
        if (current.complete) endRef.current();
      },
      onLevel: (index, levelSeed) => {
        const current = live.current.session;
        if (current.index !== index || current.seed !== levelSeed) resetSession(index, levelSeed, false, ["playing", "escaped", "paused", "dead", "timeout"].includes(screenRef.current));
      },
      onAction: (action) => {
        if (action.kind !== "firework") return;
        const current = live.current.session;
        if (!current.host || action.index !== current.index || action.seed !== current.seed ||
            (action.shooter !== current.me.id && !current.others.some(player => player.id === action.shooter && player.alive))) return;
        const projectile = createFirework(current, action.shooter, action.yaw, action.pitch);
        if (projectile) handleEvent({ type: "firework-thrown", projectile }, true);
      },
      onPlayerShot: () => {},
      onEffect: (event) => handleEvent(event, false),
    });
    roomRef.current = room;
    return () => {
      room.leave(); roomRef.current = null;
      if (scareTimer.current) clearTimeout(scareTimer.current);
    };
  }, []);

  useEffect(() => {
    const full = () => { void toggleFullscreen(); };
    const kd = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) { keys.current.clear(); syncControls(); return; }
      if (screenRef.current !== "playing") return;
      const binds = settingsRef.current.binds;
      if (event.code === binds.inventory && !event.repeat) { event.preventDefault(); toggleInventory(); return; }
      if (inventoryRef.current) { if (event.code === "Escape") toggleInventory(); return; }
      const index = hotbarIndex(event.code);
      if (index !== null) { if (!event.repeat) selectSlot(index); return; }
      if (Object.values(binds).includes(event.code) || ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
      if (event.code === binds.fullscreen && !event.repeat) { full(); return; }
      if (event.code === "Escape" && screenRef.current === "playing") { release(); setScreen("paused"); return; }
      if (event.code === binds.interact && !event.repeat && !live.current.paused) { live.current.use = true; return; }
      if (event.code === binds.punch && !event.repeat) { fire(); return; }
      keys.current.add(event.code); syncControls();
    };
    const ku = (event: KeyboardEvent) => { keys.current.delete(event.code); if (isTypingTarget(event.target)) keys.current.clear(); syncControls(); };
    const mm = (event: MouseEvent) => {
      if (document.pointerLockElement && !live.current.paused) {
        if (Math.abs(event.movementX) > 300 || Math.abs(event.movementY) > 300) return;
        const sensitivity = .002 * settingsRef.current.sensitivity;
        live.current.controls.yaw -= event.movementX * sensitivity;
        live.current.pitch = Math.max(-1.4, Math.min(1.4, live.current.pitch - event.movementY * sensitivity));
      }
    };
    const md = (event: MouseEvent) => {
      if (inventoryRef.current) return;
      if (`Mouse${event.button}` !== settingsRef.current.binds.punch || !(event.target instanceof HTMLCanvasElement) || screenRef.current !== "playing") return;
      event.preventDefault();
      if (document.pointerLockElement) fire(); else { live.current.paused = false; requestLock(); }
    };
    const lock = () => {
      if (Date.now() < fullscreenTransition.current) return;
      if (!document.pointerLockElement && screenRef.current === "playing" && !inventoryRef.current) {
        keys.current.clear(); live.current.controls.forward = live.current.controls.strafe = 0;
        live.current.paused = !isNetworked(); setScreen("paused"); screenRef.current = "paused";
      }
    };
    const blur = () => { if (Date.now() < fullscreenTransition.current) return; if (screenRef.current === "playing") { release(); setScreen("paused"); } };
    const wheel = (event: WheelEvent) => {
      if (screenRef.current !== "playing" || inventoryRef.current || isTypingTarget(event.target)) return;
      event.preventDefault(); selectSlot(cycleSlot(selectedRef.current, event.deltaY));
    };
    const mu = () => { live.current.aiming = false; };
    const contextMenu = (e: MouseEvent) => { if (e.target instanceof HTMLCanvasElement) e.preventDefault(); };
    addEventListener("wheel", wheel, { passive: false });
    addEventListener("mouseup", mu); addEventListener("contextmenu", contextMenu);
    addEventListener("keydown", kd); addEventListener("keyup", ku); addEventListener("mousemove", mm); addEventListener("mousedown", md);
    addEventListener("blur", blur); document.addEventListener("pointerlockchange", lock);
    const timer = setInterval(() => {
      const current = live.current.session;
      syncControls();
      if (run.current && !current.dead && !current.complete && !current.failed) trackActivity(current, run.current);
      setPlayerStunned(playerIsStunned(current));
      setSnapshotState(previous => Math.floor(previous.elapsed) === Math.floor(current.elapsed) && previous.timeLimit === current.timeLimit
        ? previous : { elapsed: current.elapsed, timeLimit: current.timeLimit });
      if (current.events.length) for (const event of current.events.splice(0)) handleEvent(event, current.host && isNetworked());
      const signature = worldSignature(current);
      if (signature !== lastWorld.current) { lastWorld.current = signature; bump(n => n + 1); }
      const room = roomRef.current;
      if (room && isNetworked() && netViewRef.current.status !== "connecting") {
        room.sendPlayer(current.me);
        if (current.host) room.sendSnapshot(snapshot(current));
        else if (++claimTick.current % 5 === 0) room.sendClaim(claim(current));
      }
    }, 100);
    if (import.meta.env.DEV) {
      const debug = {
        get session() { return live.current.session; }, get room() { return roomRef.current; },
        get controls() { return live.current.controls; }, get paused() { return live.current.paused; }, get screen() { return screenRef.current; }, get keys() { return [...keys.current]; },
        get pitch() { return live.current.pitch; }, set pitch(value: number) { live.current.pitch = Math.max(-1.4, Math.min(1.4, value)); },
        get selectedSlot() { return selectedRef.current; }, get heldItem() { return slotsRef.current[selectedRef.current]; },
        audio: audioLevel, fire,
        get animation() { return { punch: live.current.punch, aiming: live.current.aiming }; },
        interact: () => { const current = live.current.session, text = interact(current); if (!current.host) roomRef.current?.sendClaim(claim(current)); setMessage(text); bump((n) => n + 1); if (current.complete) endRef.current(); return text; },
        goToLevel: loadLevel,
        sim: (seconds: number) => { for (let t = 0; t < seconds; t += .05) stepSession(live.current.session, live.current.controls, .05); bump((n) => n + 1); if (live.current.session.dead || live.current.session.complete || live.current.session.failed) endRef.current(); },
      };
      Object.assign(window, { __backrooms: debug });
      const index = LEVEL_IDS.indexOf(new URLSearchParams(location.search).get("level") as typeof LEVEL_IDS[number]); if (index > 0) loadLevel(index);
    }
    return () => {
      removeEventListener("wheel", wheel);
      removeEventListener("mouseup", mu); removeEventListener("contextmenu", contextMenu);
      clearInterval(timer); removeEventListener("keydown", kd); removeEventListener("keyup", ku); removeEventListener("mousemove", mm);
      removeEventListener("mousedown", md); removeEventListener("blur", blur); document.removeEventListener("pointerlockchange", lock);
      if (selectedItemNameTimer.current) clearTimeout(selectedItemNameTimer.current);
      if (import.meta.env.DEV) delete (window as unknown as Record<string, unknown>)["__backrooms"];
    };
  }, []);

  const t = countdownSeconds(snapshotState.elapsed, snapshotState.timeLimit), minutes = String(Math.floor(t / 60)).padStart(2, "0"), seconds = String(t % 60).padStart(2, "0");
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const copyCode = async () => {
    let success = false;
    try { await navigator.clipboard.writeText(netView.code); success = true; } catch {
      const input = document.createElement("textarea"); input.value = netView.code;
      input.className = "sr-only"; root.current?.append(input); input.select();
      success = document.execCommand("copy"); input.remove();
    }
    setCopied(success); setMessage(success ? "Room code copied" : `Room code: ${netView.code}`);
    if (success) { gameSound("ui"); setTimeout(() => setCopied(false), 2000); }
  };
  const uploadEntitySkin = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setEntitySkinError("Choose an image or GIF file."); return; }
    if (file.size > 10 * 1024 * 1024) { setEntitySkinError("Choose an image smaller than 10 MB."); return; }
    if (pendingSkinUrl.current) URL.revokeObjectURL(pendingSkinUrl.current);
    const url = URL.createObjectURL(file), sequence = ++skinUploadSequence.current;
    pendingSkinUrl.current = url;
    const image = new Image();
    image.onload = () => {
      if (sequence !== skinUploadSequence.current) { URL.revokeObjectURL(url); return; }
      pendingSkinUrl.current = null;
      if (entitySkinUrl.current) URL.revokeObjectURL(entitySkinUrl.current);
      entitySkinUrl.current = url;
      setEntitySkin({ url, animated: file.type === "image/gif" });
      setEntitySkinError("");
    };
    image.onerror = () => {
      if (pendingSkinUrl.current === url) pendingSkinUrl.current = null;
      URL.revokeObjectURL(url);
      if (sequence === skinUploadSequence.current) setEntitySkinError("That image could not be opened.");
    };
    image.src = url;
  };
  const clearEntitySkin = () => {
    skinUploadSequence.current++;
    if (pendingSkinUrl.current) URL.revokeObjectURL(pendingSkinUrl.current);
    if (entitySkinUrl.current) URL.revokeObjectURL(entitySkinUrl.current);
    pendingSkinUrl.current = entitySkinUrl.current = null;
    setEntitySkin(null);
    setEntitySkinError("");
  };
  const leaveForHome = () => { roomRef.current?.leave(); };

  useEffect(() => {
    return () => {
      skinUploadSequence.current++;
      if (pendingSkinUrl.current) URL.revokeObjectURL(pendingSkinUrl.current);
      if (entitySkinUrl.current) URL.revokeObjectURL(entitySkinUrl.current);
    };
  }, []);

  useEffect(() => {
    const image = new Image();
    image.decoding = "async";
    image.src = entity3Jumpscare;
  }, []);

  return <div ref={root} className="backrooms fixed inset-0 overflow-hidden bg-hud text-foreground">
    <BackroomsCanvas live={live.current} revision={revision} entitySkin={entitySkin} onInteraction={use} onEnd={end} />
    {playerStunned && <div data-player-stunned="true" className="pointer-events-none absolute inset-0 z-40 bg-destructive/40">
      <p role="status" className="absolute inset-x-0 top-[38%] text-center font-mono text-2xl text-foreground">STUNNED · 5 SECONDS</p>
    </div>}
    {scare && shouldShowEntity3Jumpscare(s) && settings.jumpscareEnabled
      ? <div data-entity3-jumpscare="true" aria-hidden="true" className="pointer-events-none absolute inset-0 z-[60] bg-black">
        <img src={entity3Jumpscare} alt="" className="h-full w-full object-cover" />
      </div>
      : scare && <div className="pointer-events-none absolute inset-0 z-40 bg-destructive/40" />}
    <div className="pointer-events-none absolute inset-0 select-none font-mono">
      <header className="absolute inset-x-0 top-3 z-10 px-4">
        <div className="br-ui-hud-panel mx-auto flex min-h-10 w-full max-w-3xl flex-wrap items-center justify-between gap-x-5 gap-y-1 px-3 py-2 text-sm uppercase">
          <div className="min-w-0 flex-1">
            <span className="mr-3 text-xs tracking-[0.2em] text-primary">Next objective</span>
            <span className="text-foreground">{nextObjective(s)}</span>
          </div>
          <span className="shrink-0 text-primary">{minutes}:{seconds}</span>
        </div>
      </header>
      {screen === "playing" && <>
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-2xl">+</div>
        <div id="backrooms-prompt" className="absolute inset-x-0 top-[57%] text-center text-xl" />
        {s.hide && <div className="absolute inset-x-0 top-[62%] text-center text-lg text-primary">CROUCHED · 75% CHANCE TO BE MISSED</div>}
        <p className="sr-only" aria-live="polite">{message}</p>
        <div className="backrooms-touch pointer-events-auto absolute bottom-36 left-3 right-3 flex flex-wrap gap-2">
          <Button aria-label="Move left" variant="secondary" onPointerDown={() => live.current.touchX = -1} onPointerUp={() => live.current.touchX = 0} onPointerCancel={() => live.current.touchX = 0}>←</Button>
          <Button aria-label="Move forward" variant="secondary" onPointerDown={() => live.current.touchY = 1} onPointerUp={() => live.current.touchY = 0} onPointerCancel={() => live.current.touchY = 0}>↑</Button>
          <Button aria-label="Move right" variant="secondary" onPointerDown={() => live.current.touchX = 1} onPointerUp={() => live.current.touchX = 0} onPointerCancel={() => live.current.touchX = 0}>→</Button>
          <Button variant="secondary" onPointerDown={(event) => { event.preventDefault(); live.current.touchJump = true; syncControls(); }} onPointerUp={() => { live.current.touchJump = false; syncControls(); }} onPointerLeave={() => { live.current.touchJump = false; syncControls(); }} onPointerCancel={() => { live.current.touchJump = false; syncControls(); }}>Jump</Button>
          <Button variant="secondary" onClick={use}>Use</Button><Button variant="secondary" onClick={fire}>Punch</Button>
        </div>
      </>}
    </div>

    {networked && <Button variant="ghost" size="sm" title="Copy room code" aria-label="Copy room code" onClick={() => void copyCode()} className="absolute bottom-20 right-3 z-30 font-mono">{copied ? <Check /> : <Copy />}{copied ? "Copied" : netView.code}</Button>}

    {screen === "playing" && <InventoryHud session={s} slots={slots} selected={selected} selectedName={selectedItemName} onSelect={selectSlot} onSwap={moveSlot} onClose={toggleInventory} open={inventoryOpen} />}
    {screen !== "playing" && !(screen === "dead" && scare) && <div className="br-ui-overlay absolute inset-0 z-20 flex items-center justify-center overflow-y-auto p-4">
      <section className="br-ui-window my-auto w-full max-w-xl p-5 sm:p-7">
        {(screen === "brief" || screen === "paused") && <div className="mb-5 border-b border-panel-edge pb-4">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Backrooms // field report</p>
          <h1 className="mt-2 font-mono text-2xl">{screen === "paused" ? "Session paused" : `Level ${level.id} · ${level.name}`}</h1>
          <p className="mt-2 font-mono text-base text-muted-foreground">NEXT OBJECTIVE · {nextObjective(s)}</p>
        </div>}
        {screen !== "paused" && screen !== "brief" && <>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Backrooms // field report</p>
          <h1 className="mt-3 font-mono text-2xl">{screen === "dead" ? "You were found" : screen === "timeout" ? "Time is up" : screen === "finished" ? "Reality restored" : "Level escaped"}</h1>
          <h2 className="mt-1 font-mono text-2xl text-primary">{level.name}</h2>
        </>}
        {(screen === "brief" || screen === "paused") && <>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" aria-expanded={tutorialOpen} onClick={() => setTutorialOpen((open) => !open)} className="font-mono">
              {tutorialOpen ? "Close tutorial" : "Tutorial"}
            </Button>
            <Button type="button" variant="outline" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)} className="font-mono">
              {settingsOpen ? "Close settings" : "Controls & sensitivity"}
            </Button>
          </div>
          {tutorialOpen && <div className="br-ui-card mt-3 p-3 font-mono">
            <div className="space-y-3 text-base text-muted-foreground">
              <p><strong className="text-foreground">Controls:</strong> Move with your configured keys (WASD by default; arrow keys also work), look with the mouse, and use Controls &amp; sensitivity to change your keybinds or mouse sensitivity. Press {backroomsKeyName(settings.binds.interact)} near an item or mechanism to use it; press {backroomsKeyName(settings.binds.inventory)} for inventory; Escape pauses.</p>
              <p><strong className="text-foreground">Fireworks:</strong> Pick one up from a desk or drawer, select it in your hotbar, then press {backroomsKeyName(settings.binds.punch)} to throw it. The blast stuns nearby players and the horror character for five seconds, distracts the character, and briefly lights the room when it is dark.</p>
              <p><strong className="text-foreground">Your objective:</strong> {s.index === 0
                ? `Find the ladder rungs and use ${backroomsKeyName(settings.binds.interact)} at the ladder to place them one at a time. Once all 3 are in place, hold ${backroomsKeyName(settings.binds.forward)} to climb up and ${backroomsKeyName(settings.binds.back)} to descend from the same side. Find the key in the vent, then unlock the door beyond the pitfalls.`
                : s.index === 7
                  ? "Run straight for the exit. The hunt is already underway, so keep moving and avoid obstacles."
                  : `Find the ${level.required} ${level.item.toLowerCase()}s, then reach and open the exit.`}</p>
              {s.index === 0 && <p><strong className="text-foreground">Optional advancement:</strong> In the pitfall area before the exit, throw a firework through a pit hole and lure the horror character into it to earn {PITWALL_TRAP_BONUS_POINTS} bonus points on the leaderboard.</p>}
              <p><strong className="text-foreground">Stay alive:</strong> The horror character always chases the nearest living player. After a firework stun, it pursues the thrower. Hiding at a desk gives you a 75% chance to be missed. Watch the timer as the hunt gets more dangerous. On touch devices, use the on-screen movement, Jump and Use buttons.</p>
            </div>
          </div>
          }
          {settingsOpen && <BackroomsSettingsPanel settings={settings} saveError={settingsSaveError} onChange={updateSettings} />}
          {s.index === 0 && <section aria-label="Entity 3 appearance" className="br-ui-card mt-3 p-3 font-mono">
            <h2 className="text-lg text-primary">Entity 3 appearance</h2>
            <p className="mt-1 text-sm text-muted-foreground">Upload an image or GIF as its skin. This is only visible to you and resets when you refresh.</p>
            <input ref={entitySkinInput} type="file" accept="image/*" aria-label="Choose an image or GIF for Entity 3" className="sr-only" onChange={uploadEntitySkin} />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => entitySkinInput.current?.click()}>{entitySkin ? "Change image/GIF" : "Upload image/GIF"}</Button>
              {entitySkin && <Button type="button" variant="outline" onClick={clearEntitySkin}>Restore default</Button>}
            </div>
            {entitySkinError && <p role="alert" className="mt-2 text-sm text-destructive">{entitySkinError}</p>}
          </section>}
        </>}
        {screen === "dead" && <p className="mt-3 font-mono text-xl">{networked && !isHost ? "The host can restart the level. Watch the room or leave while you wait." : "Keep moving when the lights fail. Sprint between corridors and plan your escape route."}</p>}
        {screen === "timeout" && <p className="mt-3 font-mono text-xl">{networked && !isHost ? "The time limit expired. Wait for the host to restart or leave the room." : "The time limit expired before you escaped. Review your run and try a different route."}</p>}
        {screen === "escaped" && <p className="mt-3 font-mono text-xl">{s.index === 0 ? "You repaired the ladder and slipped through the wall." : "The exit leads deeper into the Backrooms."} {networked && !isHost ? "Waiting for the host to open the next level." : `Next: Level ${LEVELS[s.index + 1]?.id}.`}</p>}
        {screen === "finished" && <p className="mt-3 font-mono text-xl">{s.index === 0 ? "You found the vent key and opened the door beyond the pitfalls. You made it out." : "All eight levels escaped. You made it out."}</p>}

        {(screen === "finished" || screen === "escaped" || screen === "timeout") && result && <div className="mt-3 font-mono text-xl">
          <p>Predicted · {formatTime(result.estimateMs)}</p><p>Actual · {formatTime(result.timeMs)}</p>
          <p className="text-primary">Estimation delta · {formatTime(estimationDelta(result))}</p>
          {result.bonusPoints !== undefined && <p className="text-primary">+{result.bonusPoints} bonus points on the leaderboard</p>}
          {(screen === "finished" || screen === "escaped") && <Button className="mt-3" disabled={saved} onClick={() => { setBoard(saveEntry(result, `backrooms-level-${s.index}`)); setSaved(true); }}>{saved ? "Score saved" : "Save accuracy score"}</Button>}
          {board && <AccuracyBoard list={board} />}
        </div>}

        {reflection && (screen === "finished" || screen === "escaped" || screen === "timeout") && <div className="mt-5 border-y border-panel-edge py-4 font-mono">
          <h2 className="text-xl text-primary">Round reflection</h2>
          <h3 className="mt-2 text-lg">Time breakdown · actual play timeline</h3>
          <p className="mt-1 text-sm text-muted-foreground">Activity is inferred from movement, revisited routes or hiding, and time stopped near an interactable.</p>
          <div className="mt-3 flex h-6 overflow-hidden border border-panel-edge" role="img" aria-label={`Actual time breakdown: ${reflection.categories.map(category => `${category.label} ${category.percent}%`).join(", ")}`}>
            {reflection.categories.map((category, index) => <div key={category.id} aria-hidden="true" className={REFLECTION_COLORS[index]} style={{ width: `${category.percent}%` }} />)}
          </div>
          <div className="mt-3 space-y-2">
            {reflection.categories.map((category, index) => <div key={category.id} className="flex flex-wrap items-center gap-x-2 text-base">
              <span aria-hidden="true" className={`h-3 w-3 ${REFLECTION_COLORS[index]}`} />
              <span className="min-w-0 flex-1">{category.label}</span>
              <span>{formatTime(category.actualSeconds * 1000)} · {category.percent}% actual</span>
              <span className="text-muted-foreground">Target {category.targetPercent}%</span>
            </div>)}
          </div>
          {reflection.netErrorSeconds !== null && <>
            <p className="mt-3 text-sm text-muted-foreground">Category feedback compares your measured time with a 48% / 32% / 20% split of your total prediction.</p>
            {reflection.categories.filter(category => category.errorSeconds !== null && Math.abs(category.errorSeconds) >= 1).map(category => {
              const difference = category.errorSeconds ?? 0;
              return <p key={category.id} className="mt-1 text-base">
                You {difference > 0 ? "underestimated" : "overestimated"} {category.label.toLowerCase()} by {formatDurationShort(difference)}.
              </p>;
            })}
            <p className="mt-1 text-base text-primary">Net estimation error: {formatSignedDuration(reflection.netErrorSeconds)}.</p>
          </>}
        </div>}

        {screen === "brief" && <div className="mt-5 border-y border-panel-edge py-4">
          <PredictionInput value={prediction} onChange={setPrediction} />
          {prediction && predictedMs === null && <p role="alert" className="font-mono text-lg text-destructive">Enter a positive time like 3:45, with seconds in steps of 5 (00, 05, 10 … 55).</p>}
          <p className="mb-3 font-mono text-lg text-muted-foreground">Your prediction is separate from the phase time limit. In shared rooms, actual time starts when you enter.</p>
          <Button variant="ghost" onClick={() => setBoard(board ? null : loadBoard(`backrooms-level-${s.index}`))}>Leaderboard · this device · Level {level.id}</Button>
          {board && (board.length ? <AccuracyBoard list={board} /> : <p className="font-mono text-lg">No completed runs yet.</p>)}
          <label className="font-mono text-lg text-muted-foreground" htmlFor="time-limit">Time limit (minutes:seconds)</label>
          <input id="time-limit" type="text" inputMode="text" maxLength={6} placeholder="5:00" className={`${inputClass} mt-1 w-full`} value={netView.status === "guest" ? formatDurationInput(s.timeLimit) : timeLimitInput} disabled={networked || netView.status === "connecting"} aria-invalid={!networked && !validTimeLimit} onChange={(event) => {
            const value = event.target.value; setTimeLimitInput(value);
            const limitMs = parseTime(value);
            if (limitMs !== null) {
              s.timeLimit = limitMs / 1000;
              setSnapshotState({ elapsed: s.elapsed, timeLimit: s.timeLimit });
            }
          }} />
          <p className="mt-1 mb-3 font-mono text-lg text-muted-foreground">Enter minutes:seconds, with seconds in steps of 5 (00, 05, 10 … 55). Each phase gets one fifth of the time. Shared rooms use the host's limit.</p>
          {!networked && !validTimeLimit && <p className="mb-3 font-mono text-lg text-destructive" role="alert">Enter a positive time such as 5:00, with seconds in steps of 5.</p>}
          <label className="font-mono text-lg text-muted-foreground" htmlFor="explorer-name">Display name · no account needed</label>
          <input id="explorer-name" className={`${inputClass} mt-1 w-full`} value={playerName} maxLength={14} disabled={networked || netView.status === "connecting"} onChange={(event) => setPlayerName(event.target.value)} />
          {!networked && netView.status !== "connecting" && <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Button type="button" variant="secondary" onClick={() => void hostRoom()} disabled={!validTimeLimit || predictedMs === null}>Open to LAN <span className="text-xs text-muted-foreground">create code</span></Button>
            <div className="flex gap-2"><input aria-label="Room code" className={`${inputClass} w-full uppercase`} value={joinCode} maxLength={ROOM_CODE_LENGTH} placeholder="ROOM CODE" onChange={(event) => setJoinCode(normalizeRoomCode(event.target.value))} /><Button type="button" variant="outline" disabled={joinCode.length !== ROOM_CODE_LENGTH} onClick={() => void joinRoom()}>Join</Button></div>
          </div>}
          {netView.status === "connecting" && <p className="mt-3 font-mono text-xl text-primary">{netView.hostFound ? "Opening room" : "Finding room"} {netView.code}…</p>}
          {networked && <div className="mt-3 flex flex-wrap items-center gap-3 font-mono text-lg"><Button type="button" variant="ghost" onClick={() => void copyCode()}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : `Room ${netView.code}`}</Button><span className="text-muted-foreground">{netView.roster.map((p) => p.name).join(", ") || "Connecting…"}</span></div>}
          {netView.error && <p className="mt-2 font-mono text-lg text-destructive" role="alert">{netView.error}</p>}
        </div>}

        <div className="mt-5 flex flex-wrap gap-2">
          {(screen === "brief" || screen === "paused") && <Button onClick={start} disabled={(screen === "brief" && predictedMs === null) || (!networked && !validTimeLimit) || netView.status === "connecting" || (netView.status === "guest" && !netView.hostFound)}><Play /> {screen === "paused" ? "Resume" : networked ? "Enter shared level" : "Enter alone"}</Button>}
          {screen === "escaped" && (!networked || isHost) && <Button onClick={() => loadLevel(s.index + 1)}>Plan next level</Button>}
          {screen === "finished" && (!networked || isHost) && <Button onClick={() => loadLevel(0)}><RotateCcw />Play again</Button>}
          {screen === "timeout" && (!networked || isHost) && <Button onClick={() => loadLevel(s.index)}><RotateCcw />Retry level</Button>}
          {screen === "dead" && (!networked || isHost) && <Button onClick={() => loadLevel(s.index)}><RotateCcw />Retry level</Button>}
          {screen === "paused" && !networked && <Button variant="outline" onClick={() => { s.dead = true; release(); setScreen("dead"); }}>Give up</Button>}
          {networked && <Button variant="outline" onClick={leaveRoom}><LogOut />Leave room</Button>}
          <Button asChild variant="secondary"><Link to="/" onClick={leaveForHome}><ArrowLeft />Home</Link></Button>
          <Button aria-label="Fullscreen" title="Fullscreen" size="icon" variant="secondary" onClick={() => void toggleFullscreen()}><Expand /></Button>
        </div>
      </section>
    </div>}
  </div>;
}
