// Which Rooms the table CLI made or joined, and the fake devices it plays them as.
// Kept in .table.json at the repo root (gitignored), so each git worktree has its own.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type FakePlayer = { name: string; deviceId: string; playerId: string };
export type KnownRoom = {
  code: string;
  roomId: string;
  /** The Convex deployment URL the Room lives on. */
  url: string;
  players: FakePlayer[];
  createdAt: number;
};
type State = { rooms: KnownRoom[] };

const FILE = resolve(import.meta.dirname, "../../.table.json");

export function loadState(): State {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as State;
  } catch {
    return { rooms: [] };
  }
}

export function saveState(state: State) {
  writeFileSync(FILE, JSON.stringify(state, null, 2) + "\n");
}

export function upsertRoom(state: State, room: KnownRoom) {
  state.rooms = [room, ...state.rooms.filter((r) => !(r.code === room.code && r.url === room.url))];
}

/** The Room picked by `--room CODE`, or the newest one on this deployment. */
export function pickRoom(state: State, url: string, code?: string): KnownRoom {
  const here = state.rooms.filter((r) => r.url === url);
  if (code) {
    const found = here.find((r) => r.code === code.toUpperCase());
    if (!found) throw new Error(`No Room ${code.toUpperCase()} in .table.json for this deployment`);
    return found;
  }
  const newest = here[0];
  if (!newest) throw new Error("No Rooms yet. Run `npm run table -- new` or `npm run table -- join CODE`.");
  return newest;
}
