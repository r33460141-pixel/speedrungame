import { z } from "zod";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Claim, GameEvent, Player, Snapshot } from "./rules";
import { MAP_TRANSFORM } from "./map-data";
import { DEFAULT_TIME_LIMIT, validTimeLimitSeconds } from "./timer";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;

export function normalizeRoomCode(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH);
}

export function makeRoomCode(random: () => number = Math.random) {
  return Array.from({ length: ROOM_CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join("");
}

function randomId() {
  const values = new Uint32Array(2);
  globalThis.crypto?.getRandomValues(values);
  return `${values[0]?.toString(36) ?? Math.random().toString(36).slice(2)}${values[1]?.toString(36) ?? Math.random().toString(36).slice(2)}`.slice(0, 20);
}

const worldCoordinate = z.number().min(-100).max(Math.max(100, MAP_TRANSFORM.size));
export const playerSchema = z.object({
  id: z.string().min(1).max(24), name: z.string().min(1).max(14),
  x: worldCoordinate, y: z.number().min(-10).max(20), z: worldCoordinate,
  yaw: z.number().min(-1000).max(1000), alive: z.boolean(), hide: z.string().max(30).nullable(),
  moving: z.boolean(), sprint: z.boolean(), crouch: z.boolean(),
});
const monsterSchema = z.object({
  x: worldCoordinate, z: worldCoordinate, yaw: z.number().min(-1000).max(1000),
  active: z.boolean(), state: z.enum(["wander", "hunt", "peek", "stun", "investigate"]), timer: z.number().min(-100).max(1000),
  tx: worldCoordinate, tz: worldCoordinate, memory: z.number().min(-100).max(1000),
  victim: z.string().max(24).nullable(), passed: z.array(z.string().max(24)).max(16),
  cycle: z.number().min(-1).max(100000),
  distracted: z.boolean().default(false),
  provokedBy: z.string().min(1).max(24).nullable().default(null),
  clarkHits: z.number().int().min(0).max(5).default(0), crouched: z.boolean().default(false),
});
const fireworkProjectileSchema = z.object({
  id: z.string().min(1).max(40), owner: z.string().min(1).max(24),
  x: worldCoordinate, y: z.number().min(-10).max(20), z: worldCoordinate,
  vx: z.number().min(-20).max(20), vy: z.number().min(-20).max(20), vz: z.number().min(-20).max(20),
  age: z.number().min(0).max(5),
});
export const snapshotSchema = z.object({
  timeLimit: z.number().refine(validTimeLimitSeconds).default(DEFAULT_TIME_LIMIT),
  i: z.number().int().min(0).max(7), sd: z.number().int().nonnegative(), e: z.number().min(0).max(100000), m: monsterSchema,
  c: z.array(z.string().max(40)).max(40), o: z.array(z.string().max(40)).max(40), r: z.boolean(),
  rp: z.number().int().min(0).max(3).default(0), cl: z.boolean().default(false),
  k: z.array(z.string().max(24)).max(16), fw: z.number().int().min(0).max(64).default(0),
  pt: z.string().max(24).nullable().default(null), pf: z.number().min(0).max(100000).nullable().default(null),
  done: z.boolean(), failed: z.boolean(),
});
const claimSchema = z.object({
  c: z.array(z.string().max(40)).max(40), o: z.array(z.string().max(40)).max(40),
  r: z.boolean(), rp: z.number().int().min(0).max(3).default(0), cl: z.boolean().default(false), done: z.boolean(),
});
const levelSchema = z.object({ index: z.number().int().min(0).max(7), seed: z.number().int().nonnegative() });
export const actionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hit") }),
  z.object({ kind: z.literal("stun"), seconds: z.number().min(0).max(10) }),
  z.object({
    kind: z.literal("firework"), shooter: z.string().min(1).max(24),
    index: z.number().int().min(0).max(7), seed: z.number().int().nonnegative(),
    yaw: z.number().min(-1000).max(1000), pitch: z.number().min(-1.4).max(1.4),
  }),
]);
export const playerShotSchema = z.object({
  shooter: z.string().min(1).max(24), target: z.string().min(1).max(24),
  index: z.number().int().min(0).max(7), seed: z.number().int().nonnegative(),
});
export const effectSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("spawn") }), z.object({ type: z.literal("scare") }), z.object({ type: z.literal("noise") }),
  z.object({ type: z.literal("kill"), id: z.string().max(24) }),
  z.object({ type: z.literal("found"), id: z.string().max(24) }), z.object({ type: z.literal("missed"), id: z.string().max(24) }),
  z.object({ type: z.literal("firework-thrown"), projectile: fireworkProjectileSchema }),
  z.object({ type: z.literal("firework-exploded"), id: z.string().min(1).max(40), x: worldCoordinate, y: z.number().min(-10).max(20), z: worldCoordinate }),
  z.object({ type: z.literal("entity-skin"), url: z.string().max(850_000).regex(/^data:image\/(?:webp|gif);base64,/i).nullable(), animated: z.boolean() }),
  z.object({ type: z.literal("pitwall-trap"), owner: z.string().min(1).max(24) }),
  z.object({ type: z.literal("player-stunned"), id: z.string().min(1).max(24), shooter: z.string().min(1).max(24) }),
]);
const presenceSchema = z.object({
  id: z.string().min(1).max(24), name: z.string().min(1).max(14), role: z.enum(["host", "guest"]),
  index: z.number().int().min(0).max(7), seed: z.number().int().nonnegative(),
});

export type WorldAction = z.infer<typeof actionSchema>;
export type NetworkStatus = "offline" | "connecting" | "host" | "guest";
export interface RoomRosterEntry { id: string; name: string; host: boolean }
export interface NetworkView { status: NetworkStatus; code: string; roster: RoomRosterEntry[]; hostFound: boolean; error: string }
export const OFFLINE_VIEW: NetworkView = { status: "offline", code: "", roster: [], hostFound: false, error: "" };

type Presence = z.infer<typeof presenceSchema>;
interface Handlers {
  onView: (view: NetworkView) => void;
  onPlayers: (players: Player[]) => void;
  onHost: (info: { index: number; seed: number }) => void;
  onHostGone: () => void;
  onSnapshot: (snapshot: Snapshot) => void;
  onClaim: (claim: Claim) => void;
  onLevel: (index: number, seed: number) => void;
  onAction: (action: WorldAction) => void;
  onPlayerShot: (shot: z.infer<typeof playerShotSchema>) => void;
  onEffect: (event: GameEvent) => void;
}

// A room code is the only credential. Presence tracks membership; broadcast carries
// the ephemeral game. Nothing is persisted and no account or anonymous sign-in is used.
export class BackroomsRoom {
  readonly id = randomId();
  private channel: RealtimeChannel | null = null;
  private role: "host" | "guest" = "guest";
  private name = "Explorer";
  private index = 0;
  private seed = 0;
  private presence = new Map<string, Presence>();
  private players = new Map<string, Player>();
  private hostSignature = "";
  private hostTimer: ReturnType<typeof setTimeout> | null = null;
  private view: NetworkView = { ...OFFLINE_VIEW };

  constructor(private handlers: Handlers) {}

  private emit() { this.handlers.onView({ ...this.view, roster: [...this.view.roster] }); }

  private syncPresence() {
    if (!this.channel) return;
    const raw = this.channel.presenceState() as Record<string, unknown>;
    const next = new Map<string, Presence>();
    for (const entries of Object.values(raw)) {
      const parsed = z.array(presenceSchema).safeParse(entries);
      if (parsed.success) for (const item of parsed.data) next.set(item.id, item);
    }
    this.presence = next;
    for (const id of this.players.keys()) if (!next.has(id)) this.players.delete(id);
    this.view.roster = [...next.values()].map((p) => ({ id: p.id, name: p.name, host: p.role === "host" }));
    const host = [...next.values()].find((p) => p.role === "host");
    if (this.role === "guest") {
      const signature = host ? `${host.id}:${host.index}:${host.seed}` : "";
      if (host) {
        if (this.hostTimer) clearTimeout(this.hostTimer);
        this.hostTimer = null;
        const isNew = signature !== this.hostSignature;
        this.view.hostFound = true;
        this.view.error = "";
        this.hostSignature = signature;
        this.index = host.index; this.seed = host.seed;
        this.emit();
        if (isNew) this.handlers.onHost({ index: host.index, seed: host.seed });
      } else {
        const hadHost = this.view.hostFound;
        this.view.hostFound = false;
        this.hostSignature = "";
        if (hadHost) { this.view.error = "The host closed the room"; this.handlers.onHostGone(); }
      }
    }
    this.handlers.onPlayers([...this.players.values()].filter((p) => p.id !== this.id));
    this.emit();
  }

  private connect(role: "host" | "guest", code: string, name: string, index: number, seed: number): Promise<boolean> {
    this.leave();
    this.role = role; this.name = name.trim().slice(0, 14) || "Explorer"; this.index = index; this.seed = seed;
    this.view = { status: "connecting", code, roster: [], hostFound: role === "host", error: "" };
    this.emit();
    let channel: RealtimeChannel;
    try {
      channel = supabase.channel(`backrooms-room-${code}`, {
        config: { broadcast: { self: false }, presence: { key: this.id } },
      });
    } catch (error) {
      this.view = { ...OFFLINE_VIEW, error: error instanceof Error ? error.message : "Could not create the room connection" };
      this.emit();
      return Promise.resolve(false);
    }
    this.channel = channel;
    channel
      .on("broadcast", { event: "player" }, ({ payload }) => {
        const parsed = playerSchema.safeParse(payload);
        if (!parsed.success || parsed.data.id === this.id || !this.presence.has(parsed.data.id)) return;
        this.players.set(parsed.data.id, parsed.data);
        this.handlers.onPlayers([...this.players.values()].filter((p) => p.id !== this.id));
      })
      .on("broadcast", { event: "snapshot" }, ({ payload }) => {
        const parsed = snapshotSchema.safeParse(payload);
        if (this.role === "guest" && parsed.success) this.handlers.onSnapshot(parsed.data as Snapshot);
      })
      .on("broadcast", { event: "claim" }, ({ payload }) => {
        const parsed = claimSchema.safeParse(payload);
        if (this.role === "host" && parsed.success) this.handlers.onClaim(parsed.data);
      })
      .on("broadcast", { event: "level" }, ({ payload }) => {
        const parsed = levelSchema.safeParse(payload);
        if (this.role === "guest" && parsed.success) {
          this.index = parsed.data.index; this.seed = parsed.data.seed;
          void channel.track(this.presencePayload());
          this.handlers.onLevel(parsed.data.index, parsed.data.seed);
        }
      })
      .on("broadcast", { event: "action" }, ({ payload }) => {
        const parsed = actionSchema.safeParse(payload);
        if (this.role !== "host" || !parsed.success) return;
        const action = parsed.data;
        if (action.kind === "firework" &&
            (!this.presence.has(action.shooter) || action.index !== this.index || action.seed !== this.seed)) return;
        this.handlers.onAction(action);
      })
      .on("broadcast", { event: "player-shot" }, ({ payload }) => {
        const parsed = playerShotSchema.safeParse(payload);
        if (!parsed.success || parsed.data.target !== this.id || parsed.data.shooter === this.id ||
            !this.presence.has(parsed.data.shooter) || parsed.data.index !== this.index || parsed.data.seed !== this.seed) return;
        this.handlers.onPlayerShot(parsed.data);
      })
      .on("broadcast", { event: "effect" }, ({ payload }) => {
        const parsed = effectSchema.safeParse(payload);
        if (parsed.success && (this.role === "guest" || parsed.data.type === "entity-skin"))
          this.handlers.onEffect(parsed.data as GameEvent);
      })
      .on("presence", { event: "sync" }, () => this.syncPresence());
    return new Promise<boolean>((resolve) => {
      let settled = false, tracking = false;
      let timeout: ReturnType<typeof setTimeout>;
      const finish = (connected: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve(connected);
      };
      const fail = (message: string) => {
        if (this.channel === channel) {
          if (this.hostTimer) clearTimeout(this.hostTimer);
          this.hostTimer = null;
          this.channel = null;
          void supabase.removeChannel(channel);
          this.view = { ...OFFLINE_VIEW, error: message };
          this.emit();
        }
        finish(false);
      };
      timeout = setTimeout(() => fail("Room connection timed out. Check the connection and try again"), 15000);
      try {
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") {
            if (this.channel !== channel || tracking) { if (this.channel !== channel) finish(false); return; }
            tracking = true;
            this.view.status = role;
            this.emit();
            void channel.track(this.presencePayload()).then(() => {
              if (this.channel !== channel) { finish(false); return; }
              this.syncPresence();
              if (role === "guest" && !this.view.hostFound) {
                this.hostTimer = setTimeout(() => {
                  if (!this.view.hostFound) fail("No open room has that code yet");
                }, 8000);
              }
              finish(true);
            }).catch((error: unknown) => {
              fail(error instanceof Error ? error.message : "Could not publish room presence");
            });
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            fail(status === "TIMED_OUT"
              ? "Room connection timed out. Check the connection and try again"
              : "The room connection failed. Check the connection and try again");
          }
        });
      } catch (error) {
        fail(error instanceof Error ? error.message : "Could not subscribe to the room");
      }
    });
  }

  private presencePayload(): Presence { return { id: this.id, name: this.name, role: this.role, index: this.index, seed: this.seed }; }
  host(code: string, name: string, index: number, seed: number) { return this.connect("host", normalizeRoomCode(code), name, index, seed); }
  join(code: string, name: string) { return this.connect("guest", normalizeRoomCode(code), name, 0, 0); }

  setLevel(index: number, seed: number) {
    this.index = index; this.seed = seed;
    if (this.channel) void this.channel.track(this.presencePayload());
  }
  private send(event: string, payload: unknown) { if (this.channel) void this.channel.send({ type: "broadcast", event, payload }); }
  sendPlayer(player: Player) { this.send("player", player); }
  sendSnapshot(value: Snapshot) { if (this.role === "host") this.send("snapshot", value); }
  sendClaim(value: Claim) { if (this.role === "guest") this.send("claim", value); }
  sendLevel(index: number, seed: number) {
    this.setLevel(index, seed);
    if (this.role === "host") this.send("level", { index, seed });
  }
  sendAction(value: WorldAction) { this.send("action", value); }
  sendPlayerShot(target: string) {
    if (target !== this.id && this.presence.has(target))
      this.send("player-shot", { shooter: this.id, target, index: this.index, seed: this.seed });
  }
  sendEffect(value: GameEvent) { this.send("effect", value); }

  leave() {
    if (this.hostTimer) clearTimeout(this.hostTimer);
    this.hostTimer = null;
    if (this.channel) void supabase.removeChannel(this.channel);
    this.channel = null; this.presence.clear(); this.players.clear(); this.hostSignature = "";
    this.view = { ...OFFLINE_VIEW };
    this.emit();
  }
}
