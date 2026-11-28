// The table CLI: sets up Rooms full of fake Players and plays them, through the same public
// API a phone uses. For agents (and people) who need a Room in a given state to look at.
// Run `npm run table -- help`.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api.js";
import type { Id } from "../convex/_generated/dataModel.js";
import { ACTIONS, getView, type ActionCtx } from "./table/actions.ts";
import { intFlag, matchName, otherNames, parseArgs, type Parsed } from "./table/args.ts";
import { renderLook } from "./table/render.ts";
import { loadState, pickRoom, saveState, upsertRoom, type FakePlayer, type KnownRoom } from "./table/state.ts";

const HELP = `Usage: npm run table -- <command> [options]

Commands
  new [options]               Make a Room with a fake Host and fake Players, and start it
      --players N             How many Players besides the Host (default 3)
      --names a,b,c           Name them instead (overrides --players)
      --host NAME             The Host's name (default "Host")
      --no-cards / --no-chips Turn a feature off (both on by default)
      --jokers                Add 2 Jokers
      --starting N            Starting Chips
      --lobby                 Stay in the Lobby instead of starting
      --deal N                Then deal N cards to everyone
      --board N               Then deal N cards to the Board
  join CODE [name...]         Fake Players join an existing Room, e.g. one made on your phone
      --players N             How many, when no names are given (default 3)
  as NAME ACTION [args]       Do something as a fake Player (see Actions)
  look [NAME] [--json]        The table as that fake Player sees it (default: the first one)
  urls                        Links that open the dev site as each fake Player
  bots [--play] [--every S]   Keep the fake Players online (not Away) until Ctrl-C;
                              --play also has them Fold, Show and bet now and then
  rooms                       The Rooms in .table.json for this deployment

Options for every command
  --room CODE                 Which Room (default: the newest one made or joined here)
  --url URL                   Convex deployment (default: VITE_CONVEX_URL from .env.local)
  --site URL                  Site base for \`urls\` (default http://localhost:5173/cards/)

Actions
${Object.values(ACTIONS)
  .map((a) => `  ${a.usage.padEnd(36)}${a.summary}`)
  .join("\n")}

Examples
  npm run table -- new --players 4 --deal 2 --board 3
  npm run table -- as alice send 50 pot
  npm run table -- as host show-all
  npm run table -- look bob
  npm run table -- join K7QM Alice Bob && npm run table -- bots --play
`;

function convexUrl(flags: Parsed["flags"]): string {
  if (typeof flags.url === "string") return flags.url;
  if (process.env.VITE_CONVEX_URL) return process.env.VITE_CONVEX_URL;
  try {
    const env = readFileSync(resolve(import.meta.dirname, "../.env.local"), "utf8");
    const line = env.split("\n").find((l) => l.startsWith("VITE_CONVEX_URL="));
    if (line) return line.slice("VITE_CONVEX_URL=".length).trim();
  } catch {
    // Fall through.
  }
  throw new Error("No Convex deployment: run `npx convex dev` once, or pass --url");
}

const newDevice = () => `table-${crypto.randomUUID()}`;

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const [command = "help", ...rest] = positionals;
  if (command === "help" || flags.help) {
    console.log(HELP);
    return;
  }
  const url = convexUrl(flags);
  const client = new ConvexHttpClient(url);
  const state = loadState();
  const room = () => pickRoom(state, url, typeof flags.room === "string" ? flags.room : undefined);
  console.error(`(deployment ${url})`);

  switch (command) {
    case "new": {
      const hostName = typeof flags.host === "string" ? flags.host : "Host";
      const host: FakePlayer = { name: hostName, deviceId: newDevice(), playerId: "" };
      const made = await client.mutation(api.rooms.createRoom, { deviceId: host.deviceId, name: hostName });
      host.playerId = made.playerId;
      const known: KnownRoom = { code: made.code, roomId: made.roomId, url, players: [host], createdAt: Date.now() };
      known.players.push(...(await joinAll(client, made.code, otherNames(flags))));
      upsertRoom(state, known);
      saveState(state);

      const ctx: ActionCtx = { client, room: known, actor: host };
      await client.mutation(api.rooms.setFeatures, {
        deviceId: host.deviceId,
        roomId: made.roomId,
        cardsEnabled: !flags["no-cards"],
        chipsEnabled: !flags["no-chips"],
        jokers: !!flags.jokers,
      });
      if (flags.starting !== undefined) await ACTIONS.starting!.run(ctx, [String(intFlag(flags, "starting", 0))]);
      if (!flags.lobby) {
        await ACTIONS.start!.run(ctx, []);
        if (flags.deal !== undefined) await ACTIONS.deal!.run(ctx, [String(intFlag(flags, "deal", 0))]);
        if (flags.board !== undefined) await ACTIONS.board!.run(ctx, [String(intFlag(flags, "board", 0))]);
      }
      console.log(await look(client, known, host, false));
      console.log("");
      printUrls(known, flags);
      return;
    }
    case "join": {
      const [code, ...names] = rest;
      if (!code) throw new Error("Which Room code?");
      const joined = await joinAll(client, code, names.length ? names : otherNames(flags));
      const existing = state.rooms.find((r) => r.url === url && r.code === code.toUpperCase());
      const known: KnownRoom = existing ?? { code: code.toUpperCase(), roomId: joined[0]!.roomId, url, players: [], createdAt: Date.now() };
      known.players.push(...joined.map(({ roomId: _r, ...p }) => p));
      upsertRoom(state, known);
      saveState(state);
      console.log(`${joined.map((p) => p.name).join(", ")} joined Room ${known.code}`);
      return;
    }
    case "as": {
      const [who, actionName, ...args] = rest;
      const known = room();
      const actor = matchName(known.players, who ?? "");
      const action = ACTIONS[actionName ?? ""];
      if (!action) throw new Error(`Unknown action "${actionName ?? ""}". Try: ${Object.keys(ACTIONS).join(", ")}`);
      console.log(await action.run({ client, room: known, actor }, args));
      return;
    }
    case "look": {
      const known = room();
      const actor = rest[0] ? matchName(known.players, rest[0]) : known.players[0]!;
      console.log(await look(client, known, actor, !!flags.json));
      return;
    }
    case "urls":
      printUrls(room(), flags);
      return;
    case "rooms": {
      const here = state.rooms.filter((r) => r.url === url);
      if (!here.length) console.log("No Rooms yet.");
      for (const r of here) console.log(`${r.code}  ${new Date(r.createdAt).toLocaleString()}  ${r.players.map((p) => p.name).join(", ")}`);
      return;
    }
    case "bots":
      await bots(client, room(), !!flags.play, intFlag(flags, "every", 4));
      return;
    default:
      throw new Error(`Unknown command "${command}". Run \`npm run table -- help\`.`);
  }
}

async function joinAll(client: ConvexHttpClient, code: string, names: string[]) {
  const joined: (FakePlayer & { roomId: string })[] = [];
  for (const name of names) {
    const deviceId = newDevice();
    const r = await client.mutation(api.rooms.joinRoom, { deviceId, code: code.toUpperCase(), name });
    joined.push({ name, deviceId, playerId: r.playerId, roomId: r.roomId });
  }
  if (!joined.length) throw new Error("Nobody to join");
  return joined;
}

async function look(client: ConvexHttpClient, known: KnownRoom, actor: FakePlayer, json: boolean) {
  const args = { deviceId: actor.deviceId, roomId: known.roomId as Id<"rooms"> };
  const view = await getView({ client, room: known, actor });
  if (!view) throw new Error(`${actor.name} isn't in Room ${known.code} any more`);
  const [table, activity] = await Promise.all([
    client.query(api.cards.table, args),
    client.query(api.activity.feed, { ...args, limit: 8 }),
  ]);
  if (json) return JSON.stringify({ ...view, table, activity }, null, 2);
  return renderLook({ ...view, table, activity });
}

function printUrls(known: KnownRoom, flags: Parsed["flags"]) {
  const site = (typeof flags.site === "string" ? flags.site : "http://localhost:5173/cards/").replace(/\/?$/, "/");
  console.log(`Open as (dev builds only; each tab can be a different Player):`);
  for (const p of known.players) console.log(`  ${p.name.padEnd(8)} ${site}r/${known.roomId}?device=${p.deviceId}`);
}

/** Heartbeats for every fake Player, and with `play`, a little random play from the non-Hosts. */
async function bots(client: ConvexHttpClient, known: KnownRoom, play: boolean, everySeconds: number) {
  const sessions = new Map(known.players.map((p) => [p.deviceId, crypto.randomUUID()]));
  const intervalMs = Math.max(1, everySeconds) * 1000;
  console.log(`Keeping ${known.players.map((p) => p.name).join(", ")} online in ${known.code}${play ? ", and playing" : ""}. Ctrl-C to stop.`);
  for (;;) {
    for (const p of known.players) {
      const roomId = known.roomId as Id<"rooms">;
      const beat = await client.mutation(api.presence.heartbeat, {
        deviceId: p.deviceId,
        roomId,
        sessionId: sessions.get(p.deviceId)!,
        interval: intervalMs * 3,
      });
      if (!beat) continue;
      if (play) {
        try {
          const line = await botMove(client, known, p);
          if (line) console.log(line);
        } catch (e) {
          console.log(`${p.name}: ${message(e)}`);
        }
      }
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

async function botMove(client: ConvexHttpClient, known: KnownRoom, p: FakePlayer): Promise<string | null> {
  const ctx: ActionCtx = { client, room: known, actor: p };
  const view = await getView(ctx);
  if (!view || view.isHost || view.room.stage !== "inPlay") return null;
  const table = await client.query(api.cards.table, { deviceId: p.deviceId, roomId: known.roomId as Id<"rooms"> });
  const holding = table && table.myHand.length > 0 && !table.myHand.every((c) => c.faceUp);
  const roll = Math.random();
  if (holding && table.board.length >= 5 && roll < 0.5) return await ACTIONS.show!.run(ctx, []);
  if (holding && roll < 0.08) return await ACTIONS.fold!.run(ctx, []);
  if (view.room.chipsEnabled && view.pots.length && view.me.chips > 0 && (holding || !table) && roll > 0.85) {
    const bet = Math.min(view.me.chips, 10 * (1 + Math.floor(Math.random() * 5)));
    return await ACTIONS.send!.run(ctx, [String(bet), view.pots[0]!.name]);
  }
  return null;
}

function message(e: unknown) {
  if (e instanceof ConvexError && typeof e.data === "string") return e.data;
  return e instanceof Error ? e.message : String(e);
}

main().catch((e) => {
  console.error(message(e));
  process.exitCode = 1;
});
