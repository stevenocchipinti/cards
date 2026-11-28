import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { buildDeck, dealOrder, MAX_DECK, shuffle as shuffled } from "./lib/deck";
import { nextActivitySeq } from "./lib/activitySeq";
import { cardsOn, fail, findPlayer, requireCards, requireHost, requireInPlay, requirePlayer } from "./lib/auth";
import type { cardMoveKind } from "./schema";

// The Deck: Deal, Fold, Show, Shuffle and Fold Reversal (docs/PRD.md › Milestone 2: Cards).
// Terms are in GLOSSARY.md › Cards.
//
// Hidden means hidden. A card's identity leaves the server only when it's face up (the Board
// or a shown Hand) or when it's sent to the Player holding it. Nothing else is ever returned:
// not the Deck order, not the Muck, not another Player's unshown cards, and not to the Host
// either. Card _ids are never returned at all, so a card can't be followed from a face-up
// place into a hidden one.

type CardMoveKind = Infer<typeof cardMoveKind>;
type Card = Doc<"cards">;

async function roomCards(ctx: QueryCtx, roomId: Id<"rooms">): Promise<Card[]> {
  const cards = await ctx.db
    .query("cards")
    .withIndex("by_roomId", (q) => q.eq("roomId", roomId))
    .take(MAX_DECK);
  return cards.sort((a, b) => a.position - b.position);
}

function handOf(cards: Card[], playerId: Id<"players">) {
  return cards.filter((c) => c.place === "hand" && c.playerId === playerId);
}

/** The position after the last card already in a place, so new arrivals go on the end. */
function nextPosition(cards: Card[], inPlace: (c: Card) => boolean) {
  return cards.filter(inPlace).reduce((max, c) => Math.max(max, c.position + 1), 0);
}

function checkCount(count: number) {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_DECK) {
    fail(`Number of cards must be a whole number from 1 to ${MAX_DECK}`);
  }
}

function requireCardsInPlay(room: Doc<"rooms">) {
  requireInPlay(room);
  requireCards(room);
}

async function record(
  ctx: MutationCtx,
  room: Doc<"rooms">,
  kind: CardMoveKind,
  fields: Omit<Doc<"cardMoves">, "_id" | "_creationTime" | "roomId" | "seq" | "kind" | "epoch">,
) {
  return await ctx.db.insert("cardMoves", {
    roomId: room._id,
    seq: await nextActivitySeq(ctx, room._id),
    kind,
    epoch: room.cardEpoch ?? 0,
    ...fields,
  });
}

/** Builds the Room's Deck in a new random order with every Hand empty. Called at Start. */
export async function createDeck(ctx: MutationCtx, room: Doc<"rooms">) {
  const order = shuffled(buildDeck(room.jokers === true));
  for (const [position, card] of order.entries()) {
    await ctx.db.insert("cards", { roomId: room._id, card, place: "deck", position, faceUp: false });
  }
  await ctx.db.patch("rooms", room._id, { cardEpoch: 1 });
}

/** Moves cards to the Muck, face down, recording how each was so a Reversal can restore it. */
async function toMuck(ctx: MutationCtx, all: Card[], cards: Card[]) {
  let position = nextPosition(all, (c) => c.place === "muck");
  const moved = [];
  for (const c of cards) {
    moved.push({ cardId: c._id, faceUp: c.faceUp });
    await ctx.db.patch("cards", c._id, { place: "muck", playerId: undefined, position: position++, faceUp: false });
  }
  return moved;
}

/** A leaving or removed Player's Hand goes to the Muck. Called by Leave and Remove. */
export async function muckHand(
  ctx: MutationCtx,
  room: Doc<"rooms">,
  player: Doc<"players">,
  by: Doc<"players">,
  kind: "leave" | "removal",
) {
  if (!cardsOn(room)) return;
  const all = await roomCards(ctx, room._id);
  const hand = handOf(all, player._id);
  if (hand.length === 0) return;
  await toMuck(ctx, all, hand);
  await record(ctx, room, kind, { byPlayerId: by._id, playerId: player._id, count: hand.length });
}

/**
 * Host: Deal `count` cards to each chosen Player (Away Players too), one at a time clockwise
 * around the Seating Order from the Host's left, added to what they already hold. All or
 * nothing: refused when the Deck doesn't have enough.
 */
export const deal = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms"), playerIds: v.array(v.id("players")), count: v.number() },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player: host } = await requireHost(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    checkCount(args.count);
    if (args.playerIds.length === 0) fail("Choose at least one Player to deal to");
    if (new Set(args.playerIds).size !== args.playerIds.length) fail("Each Player can only be chosen once");
    for (const id of args.playerIds) {
      if (!room.seatingOrder.includes(id)) fail("That Player isn't in this Room");
    }
    const order = dealOrder(room.seatingOrder, args.playerIds, room.hostPlayerId, args.count);
    const all = await roomCards(ctx, room._id);
    const deck = all.filter((c) => c.place === "deck");
    if (order.length > deck.length) {
      fail(`The Deck only has ${deck.length} card${deck.length === 1 ? "" : "s"} left`);
    }
    const next = new Map(args.playerIds.map((id) => [id, nextPosition(handOf(all, id), () => true)]));
    for (const [i, playerId] of order.entries()) {
      const position = next.get(playerId)!;
      next.set(playerId, position + 1);
      await ctx.db.patch("cards", deck[i]!._id, { place: "hand", playerId, position, faceUp: false });
    }
    for (const id of args.playerIds) await ctx.db.patch("players", id, { foldedEpoch: undefined });
    return await record(ctx, room, "deal", {
      byPlayerId: host._id,
      count: order.length,
      dealtTo: dealOrder(room.seatingOrder, args.playerIds, room.hostPlayerId, 1),
      perPlayer: args.count,
    });
  },
});

/** Host: Deal `count` cards from the Deck face up to the Board. */
export const dealToBoard = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms"), count: v.number() },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player: host } = await requireHost(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    checkCount(args.count);
    const all = await roomCards(ctx, room._id);
    const deck = all.filter((c) => c.place === "deck");
    if (args.count > deck.length) {
      fail(`The Deck only has ${deck.length} card${deck.length === 1 ? "" : "s"} left`);
    }
    const board = all.filter((c) => c.place === "board");
    let position = nextPosition(board, () => true);
    const dealt = deck.slice(0, args.count);
    for (const c of dealt) {
      await ctx.db.patch("cards", c._id, { place: "board", position: position++, faceUp: true });
    }
    return await record(ctx, room, "board", {
      byPlayerId: host._id,
      count: dealt.length,
      faceUp: [{ cards: dealt.map((c) => c.card) }],
      board: [...board, ...dealt].map((c) => c.card),
    });
  },
});

/** Any Player: Fold, moving their whole Hand face down to the Muck. */
export const fold = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms") },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player } = await requirePlayer(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    const all = await roomCards(ctx, room._id);
    const hand = handOf(all, player._id);
    if (hand.length === 0) fail("You have no cards to Fold");
    const moved = await toMuck(ctx, all, hand);
    await ctx.db.patch("players", player._id, { foldedEpoch: room.cardEpoch ?? 0 });
    return await record(ctx, room, "fold", {
      byPlayerId: player._id,
      playerId: player._id,
      count: hand.length,
      moved,
      into: "muck",
    });
  },
});

/** Any Player: Show, turning their whole Hand face up for everyone. Can't be undone. */
export const show = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms") },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player } = await requirePlayer(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    const hand = handOf(await roomCards(ctx, room._id), player._id);
    if (hand.length === 0) fail("You have no cards to Show");
    const hidden = hand.filter((c) => !c.faceUp);
    if (hidden.length === 0) fail("Your Hand is already face up");
    for (const c of hidden) await ctx.db.patch("cards", c._id, { faceUp: true });
    return await record(ctx, room, "show", {
      byPlayerId: player._id,
      playerId: player._id,
      count: hidden.length,
      faceUp: [{ playerId: player._id, cards: hand.map((c) => c.card) }],
    });
  },
});

/** Host: make everyone Show. Turns over every Hand that holds cards (a Folded Hand holds none). */
export const showAll = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms") },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player: host } = await requireHost(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    const all = await roomCards(ctx, room._id);
    const faceUp = [];
    let count = 0;
    for (const playerId of room.seatingOrder) {
      const hand = handOf(all, playerId);
      const hidden = hand.filter((c) => !c.faceUp);
      if (hidden.length === 0) continue;
      for (const c of hidden) await ctx.db.patch("cards", c._id, { faceUp: true });
      count += hidden.length;
      faceUp.push({ playerId, cards: hand.map((c) => c.card) });
    }
    if (count === 0) fail("There are no face-down Hands to Show");
    return await record(ctx, room, "showAll", { byPlayerId: host._id, count, faceUp });
  },
});

/** Host: Shuffle, gathering every card into the Deck in a new random order. */
export const shuffle = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms") },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player: host } = await requireHost(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    const all = await roomCards(ctx, room._id);
    for (const [position, c] of shuffled(all).entries()) {
      await ctx.db.patch("cards", c._id, { place: "deck", playerId: undefined, position, faceUp: false });
    }
    const epoch = (room.cardEpoch ?? 0) + 1;
    await ctx.db.patch("rooms", room._id, { cardEpoch: epoch });
    return await record(ctx, { ...room, cardEpoch: epoch }, "shuffle", {
      byPlayerId: host._id,
      count: all.length,
    });
  },
});

/** Whether a card move can be reversed now, ignoring whether it already has been. */
function reversibleNow(m: Doc<"cardMoves">, room: Doc<"rooms">, player: Doc<"players"> | null) {
  if (m.kind !== "fold" && m.kind !== "reversal") return "Only a Fold can be reversed";
  if (m.epoch !== (room.cardEpoch ?? 0)) return "A Fold can't be reversed after a Shuffle";
  if (!player || player.status !== "active") return "That Player is no longer in the Room";
  return null;
}

/**
 * Host: a Reversal of a Fold, putting the same cards back in that Player's Hand as they were.
 * Refused after a Shuffle. It's a new entry, and reversing it Folds those cards again. Each
 * entry can be reversed once, so a double tap can't undo it twice.
 */
export const reverse = mutation({
  args: { deviceId: v.string(), roomId: v.id("rooms"), moveId: v.id("cardMoves") },
  returns: v.id("cardMoves"),
  handler: async (ctx, args) => {
    const { room, player: host } = await requireHost(ctx, args.roomId, args.deviceId);
    requireCardsInPlay(room);
    const original = await ctx.db.get("cardMoves", args.moveId);
    if (!original || original.roomId !== room._id) fail("Card move not found");
    const player = original.playerId ? await ctx.db.get("players", original.playerId) : null;
    const reason = reversibleNow(original, room, player);
    if (reason) fail(reason);
    const existing = await ctx.db
      .query("cardMoves")
      .withIndex("by_reversesId", (q) => q.eq("reversesId", original._id))
      .first();
    if (existing) fail("That has already been reversed");

    const all = await roomCards(ctx, room._id);
    const byId = new Map(all.map((c) => [c._id, c]));
    const cards = (original.moved ?? []).map((m) => ({ before: m, card: byId.get(m.cardId) }));
    const stillThere = cards.every(({ card }) =>
      original.into === "muck"
        ? card?.place === "muck"
        : card?.place === "hand" && card.playerId === player!._id,
    );
    if (!stillThere || cards.length === 0) fail("Those cards have moved since");

    let moved;
    let into: "hand" | "muck";
    if (original.into === "muck") {
      into = "hand";
      let position = nextPosition(handOf(all, player!._id), () => true);
      moved = [];
      for (const { before, card } of cards) {
        moved.push({ cardId: card!._id, faceUp: card!.faceUp });
        await ctx.db.patch("cards", card!._id, {
          place: "hand",
          playerId: player!._id,
          position: position++,
          faceUp: before.faceUp,
        });
      }
    } else {
      into = "muck";
      moved = await toMuck(ctx, all, cards.map(({ card }) => card!));
    }
    // Back in the Hand means not Folded; mucked again means Folded again.
    await ctx.db.patch("players", player!._id, { foldedEpoch: into === "muck" ? (room.cardEpoch ?? 0) : undefined });
    return await record(ctx, room, "reversal", {
      byPlayerId: host._id,
      playerId: player!._id,
      count: cards.length,
      reversesId: original._id,
      moved,
      into,
    });
  },
});

const handView = v.object({
  playerId: v.id("players"),
  count: v.number(),
  /** In Hand order: the card when it's face up, null for a face-down one. */
  cards: v.array(v.union(v.string(), v.null())),
});

/**
 * What the caller can see of the cards: counts for everything face down, faces for the Board,
 * shown cards and their own Hand. The Host sees exactly what any Player sees. Null when the
 * caller isn't in the Room or Cards is off.
 */
export const table = query({
  args: { deviceId: v.string(), roomId: v.id("rooms") },
  returns: v.union(
    v.null(),
    v.object({
      deckCount: v.number(),
      muckCount: v.number(),
      board: v.array(v.string()),
      /** Every Player holding cards, in Seating Order. */
      hands: v.array(handView),
      /** The caller's own Hand, faces included. */
      myHand: v.array(v.object({ card: v.string(), faceUp: v.boolean() })),
      /** Whether the caller holds nothing because they Folded since the last Shuffle or Deal to them. */
      folded: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const found = await findPlayer(ctx, args.roomId, args.deviceId);
    if (!found || !cardsOn(found.room)) return null;
    const { room, player } = found;
    const all = await roomCards(ctx, room._id);
    const holders = [...room.seatingOrder];
    for (const c of all) {
      if (c.place === "hand" && c.playerId && !holders.includes(c.playerId)) holders.push(c.playerId);
    }
    const hands = holders
      .map((playerId) => {
        const hand = handOf(all, playerId);
        return { playerId, count: hand.length, cards: hand.map((c) => (c.faceUp ? c.card : null)) };
      })
      .filter((h) => h.count > 0);
    const myHand = handOf(all, player._id).map((c) => ({ card: c.card, faceUp: c.faceUp }));
    return {
      deckCount: all.filter((c) => c.place === "deck").length,
      muckCount: all.filter((c) => c.place === "muck").length,
      board: all.filter((c) => c.place === "board").map((c) => c.card),
      hands,
      myHand,
      folded: myHand.length === 0 && player.foldedEpoch === (room.cardEpoch ?? 0),
    };
  },
});

/** A card move as Activity shows it. Only face-up cards are named. */
export const cardMoveEntry = v.object({
  type: v.literal("cards"),
  _id: v.id("cardMoves"),
  _creationTime: v.number(),
  /** Its number in the Room's Activity, shared with Transfers. Null only for rows older than numbering. */
  seq: v.union(v.number(), v.null()),
  kind: v.union(
    v.literal("deal"),
    v.literal("board"),
    v.literal("fold"),
    v.literal("show"),
    v.literal("showAll"),
    v.literal("shuffle"),
    v.literal("reversal"),
    v.literal("leave"),
    v.literal("removal"),
  ),
  byPlayerId: v.union(v.id("players"), v.null()),
  /** The Player whose Hand it's about: fold, show, reversal, leave, removal. */
  playerId: v.union(v.id("players"), v.null()),
  /** How many cards moved (deal: in total) or were turned face up. */
  count: v.number(),
  /** deal: who was dealt in, in the order they got their first card, and how many each. */
  dealtTo: v.union(v.array(v.id("players")), v.null()),
  perPlayer: v.union(v.number(), v.null()),
  /** Cards this move turned face up: the Board's (playerId null) or a shown Hand's. */
  faceUp: v.array(v.object({ playerId: v.union(v.id("players"), v.null()), cards: v.array(v.string()) })),
  /** board: the whole Board after this Deal. Null for other kinds and for older entries. */
  board: v.union(v.array(v.string()), v.null()),
  reversesId: v.union(v.id("cardMoves"), v.null()),
  reversesSeq: v.union(v.number(), v.null()),
  reversedById: v.union(v.id("cardMoves"), v.null()),
  reversedBySeq: v.union(v.number(), v.null()),
  /**
   * reversal: true when it undoes a Fold, false when it Folds the Hand again (a Reversal of a
   * Reversal). Null for other kinds.
   */
  undoesFold: v.union(v.boolean(), v.null()),
  /** Whether the Host can reverse it now (a Fold, or a Reversal of one, before the next Shuffle). */
  reversible: v.boolean(),
});

export type CardMoveEntry = Infer<typeof cardMoveEntry>;

/** How many Reversals of Reversals undoesFold follows back before giving up. */
const MAX_REVERSAL_CHAIN = 100;

/**
 * The public view of card moves for Activity, newest first. Never includes the private `moved`
 * cards. On the newest page (`newest`) every Reversal of a row is in the page too; on an older
 * page it's looked up, as is anything a Reversal points back to.
 */
export async function cardMoveEntries(
  ctx: QueryCtx,
  room: Doc<"rooms">,
  rows: Doc<"cardMoves">[],
  newest: boolean,
): Promise<CardMoveEntry[]> {
  const known = new Map<Id<"cardMoves">, Doc<"cardMoves"> | null>(rows.map((r) => [r._id, r]));
  const load = async (id: Id<"cardMoves">) => {
    if (!known.has(id)) known.set(id, await ctx.db.get("cardMoves", id));
    return known.get(id) ?? null;
  };
  const reversedBy = new Map<Id<"cardMoves">, Doc<"cardMoves">>();
  for (const r of rows) if (r.reversesId) reversedBy.set(r.reversesId, r);
  const players = new Map<Id<"players">, Doc<"players"> | null>();
  for (const r of rows) {
    if (r.playerId && !players.has(r.playerId)) players.set(r.playerId, await ctx.db.get("players", r.playerId));
  }

  // Follows a Reversal back to its Fold: each hop flips between undoing and redoing it.
  async function undoesFold(r: Doc<"cardMoves">): Promise<boolean | null> {
    let undoes = true;
    let at: Doc<"cardMoves"> | null = r;
    for (let hops = 0; at?.kind === "reversal" && at.reversesId && hops < MAX_REVERSAL_CHAIN; hops++) {
      at = await load(at.reversesId);
      if (at?.kind === "fold") return undoes;
      undoes = !undoes;
    }
    return null;
  }

  const entries: CardMoveEntry[] = [];
  for (const r of rows) {
    let reversal = reversedBy.get(r._id) ?? null;
    if (!reversal && !newest && (r.kind === "fold" || r.kind === "reversal")) {
      reversal = await ctx.db
        .query("cardMoves")
        .withIndex("by_reversesId", (q) => q.eq("reversesId", r._id))
        .first();
    }
    const original = r.reversesId ? await load(r.reversesId) : null;
    const player = r.playerId ? (players.get(r.playerId) ?? null) : null;
    entries.push({
      type: "cards" as const,
      _id: r._id,
      _creationTime: r._creationTime,
      seq: r.seq ?? null,
      kind: r.kind,
      byPlayerId: r.byPlayerId ?? null,
      playerId: r.playerId ?? null,
      count: r.count,
      dealtTo: r.dealtTo ?? null,
      perPlayer: r.perPlayer ?? null,
      faceUp: (r.faceUp ?? []).map((f) => ({ playerId: f.playerId ?? null, cards: f.cards })),
      board: r.board ?? null,
      reversesId: r.reversesId ?? null,
      reversesSeq: original?.seq ?? null,
      reversedById: reversal?._id ?? null,
      reversedBySeq: reversal?.seq ?? null,
      undoesFold: r.kind === "reversal" ? await undoesFold(r) : null,
      reversible: reversal === null && reversibleNow(r, room, player) === null,
    });
  }
  return entries;
}
