// What a fake Player can do, one entry per action. Each is a thin call to a public mutation,
// made with that Player's own deviceId, so the CLI has no powers a real phone doesn't.
// Kept as a plain registry so another front end (WebMCP, say) can wrap the same list.

import type { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api.js";
import type { Id } from "../../convex/_generated/dataModel.js";
import { matchName, positiveInt } from "./args.ts";
import type { FakePlayer, KnownRoom } from "./state.ts";

export type ActionCtx = { client: ConvexHttpClient; room: KnownRoom; actor: FakePlayer };

export type Action = {
  usage: string;
  summary: string;
  run: (ctx: ActionCtx, args: string[]) => Promise<string>;
};

type RoomView = NonNullable<Awaited<ReturnType<typeof getView>>>;

export async function getView(ctx: ActionCtx) {
  return await ctx.client.query(api.rooms.getRoom, { deviceId: ctx.actor.deviceId, roomId: ctx.room.roomId });
}

async function view(ctx: ActionCtx): Promise<RoomView> {
  const v = await getView(ctx);
  if (!v) throw new Error(`${ctx.actor.name} isn't in Room ${ctx.room.code} any more`);
  return v;
}

function base(ctx: ActionCtx) {
  return { deviceId: ctx.actor.deviceId, roomId: ctx.room.roomId as Id<"rooms"> };
}

function activePlayer(v: RoomView, typed: string) {
  return matchName(
    v.players.filter((p) => p.status === "active"),
    typed,
  );
}

/** A Player by name, or a Pot: `pot` for the only Pot, or the Pot's name. */
function target(v: RoomView, typed: string) {
  const pot = typed.toLowerCase() === "pot" && v.pots.length === 1 ? v.pots[0] : v.pots.find((p) => p.name.toLowerCase() === typed.toLowerCase());
  if (pot) return { kind: "pot" as const, potId: pot._id, name: pot.name };
  const p = activePlayer(v, typed);
  return { kind: "player" as const, playerId: p._id, name: p.name };
}

function asTarget(t: ReturnType<typeof target>) {
  return t.kind === "pot" ? { kind: t.kind, potId: t.potId } : { kind: t.kind, playerId: t.playerId };
}

export const ACTIONS: Record<string, Action> = {
  start: {
    usage: "start",
    summary: "Host: take the Room from the Lobby to In Play",
    run: async (ctx) => {
      await ctx.client.mutation(api.rooms.startRoom, base(ctx));
      return "Room is In Play";
    },
  },
  starting: {
    usage: "starting <chips>",
    summary: "Host, in the Lobby: set Starting Chips",
    run: async (ctx, [n]) => {
      const amount = positiveInt(n, "Starting Chips");
      await ctx.client.mutation(api.rooms.setStartingChips, { ...base(ctx), amount });
      return `Starting Chips set to ${amount}`;
    },
  },
  features: {
    usage: "features [cards|no-cards] [chips|no-chips] [jokers|no-jokers]",
    summary: "Host, in the Lobby: turn Cards, Chips and Jokers on or off",
    run: async (ctx, words) => {
      const set: { cardsEnabled?: boolean; chipsEnabled?: boolean; jokers?: boolean } = {};
      for (const w of words) {
        const on = !w.startsWith("no-");
        const what = w.replace(/^no-/, "");
        if (what === "cards") set.cardsEnabled = on;
        else if (what === "chips") set.chipsEnabled = on;
        else if (what === "jokers") set.jokers = on;
        else throw new Error(`Unknown feature "${w}"`);
      }
      await ctx.client.mutation(api.rooms.setFeatures, { ...base(ctx), ...set });
      return "Features updated";
    },
  },
  deal: {
    usage: "deal <count> [player...]",
    summary: "Host: deal cards to the named Players, or everyone",
    run: async (ctx, [n, ...names]) => {
      const count = positiveInt(n, "Card count");
      const v = await view(ctx);
      const active = v.room.seatingOrder.filter((id) => v.players.some((p) => p._id === id && p.status === "active"));
      const playerIds = names.length ? names.map((name) => activePlayer(v, name)._id) : active;
      await ctx.client.mutation(api.cards.deal, { ...base(ctx), playerIds, count });
      return `Dealt ${count} to ${playerIds.length} Player${playerIds.length === 1 ? "" : "s"}`;
    },
  },
  board: {
    usage: "board <count>",
    summary: "Host: deal cards face up to the Board",
    run: async (ctx, [n]) => {
      const count = positiveInt(n, "Card count");
      await ctx.client.mutation(api.cards.dealToBoard, { ...base(ctx), count });
      return `Dealt ${count} to the Board`;
    },
  },
  fold: {
    usage: "fold",
    summary: "Fold your Hand to the Muck",
    run: async (ctx) => {
      await ctx.client.mutation(api.cards.fold, base(ctx));
      return `${ctx.actor.name} folded`;
    },
  },
  show: {
    usage: "show",
    summary: "Show your Hand to everyone",
    run: async (ctx) => {
      await ctx.client.mutation(api.cards.show, base(ctx));
      return `${ctx.actor.name} showed`;
    },
  },
  "show-all": {
    usage: "show-all",
    summary: "Host: make everyone Show",
    run: async (ctx) => {
      await ctx.client.mutation(api.cards.showAll, base(ctx));
      return "Everyone showed";
    },
  },
  shuffle: {
    usage: "shuffle",
    summary: "Host: gather every card and Shuffle the Deck",
    run: async (ctx) => {
      await ctx.client.mutation(api.cards.shuffle, base(ctx));
      return "Shuffled";
    },
  },
  send: {
    usage: "send <chips> <player|pot>",
    summary: "Transfer your own Chips to a Player or a Pot",
    run: async (ctx, [n, to]) => {
      const amount = positiveInt(n, "Amount");
      const t = target(await view(ctx), to ?? "pot");
      await ctx.client.mutation(api.chips.send, { ...base(ctx), to: asTarget(t), amount });
      return `${ctx.actor.name} sent ${amount} to ${t.name}`;
    },
  },
  give: {
    usage: "give <chips> <player|pot>",
    summary: "Host: give Chips from the Bank",
    run: async (ctx, [n, to]) => {
      const amount = positiveInt(n, "Amount");
      if (!to) throw new Error("Give to whom?");
      const t = target(await view(ctx), to);
      await ctx.client.mutation(api.chips.bankGive, { ...base(ctx), to: asTarget(t), amount });
      return `Bank gave ${amount} to ${t.name}`;
    },
  },
  award: {
    usage: "award <chips> <player> [pot]",
    summary: "Host: Award Chips from a Pot to a Player",
    run: async (ctx, [n, who, potName]) => {
      const amount = positiveInt(n, "Amount");
      if (!who) throw new Error("Award to whom?");
      const v = await view(ctx);
      const p = activePlayer(v, who);
      const pot = potName ? target(v, potName) : v.pots.length === 1 ? target(v, "pot") : null;
      if (!pot || pot.kind !== "pot") throw new Error("Which Pot? Name it after the Player");
      await ctx.client.mutation(api.chips.award, { ...base(ctx), potId: pot.potId, playerId: p._id, amount });
      return `Awarded ${amount} from ${pot.name} to ${p.name}`;
    },
  },
  pot: {
    usage: "pot <name>",
    summary: "Host: add a named Pot",
    run: async (ctx, words) => {
      const name = words.join(" ");
      if (!name) throw new Error("Name the Pot");
      await ctx.client.mutation(api.chips.createPot, { ...base(ctx), name });
      return `Added Pot ${name}`;
    },
  },
  remove: {
    usage: "remove <player>",
    summary: "Host: Remove a Player",
    run: async (ctx, [who]) => {
      const p = activePlayer(await view(ctx), who ?? "");
      await ctx.client.mutation(api.rooms.removePlayer, { ...base(ctx), playerId: p._id });
      return `Removed ${p.name}`;
    },
  },
  host: {
    usage: "host <player>",
    summary: "Host: hand over the Host role",
    run: async (ctx, [who]) => {
      const p = activePlayer(await view(ctx), who ?? "");
      await ctx.client.mutation(api.rooms.handOverHost, { ...base(ctx), playerId: p._id });
      return `${p.name} is now Host`;
    },
  },
  leave: {
    usage: "leave",
    summary: "Leave the Room (the Host must hand over or end it first)",
    run: async (ctx) => {
      await ctx.client.mutation(api.rooms.leaveRoom, base(ctx));
      return `${ctx.actor.name} left`;
    },
  },
  end: {
    usage: "end",
    summary: "Host: End the Room for everyone",
    run: async (ctx) => {
      await ctx.client.mutation(api.rooms.endRoom, base(ctx));
      return "Room Ended";
    },
  },
};
