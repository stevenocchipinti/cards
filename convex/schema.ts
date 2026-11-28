import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Terms (Room, Player, Pot, Transfer, Bearing...) are defined in GLOSSARY.md.

export const stage = v.union(
  v.literal("lobby"),
  v.literal("inPlay"),
  v.literal("ended"),
);

/** Anything that can hold Chips. The Bank is unlimited and Host-only. */
export const holder = v.union(
  v.object({ kind: v.literal("player"), playerId: v.id("players") }),
  v.object({ kind: v.literal("pot"), potId: v.id("pots") }),
  v.object({ kind: v.literal("bank") }),
);

/** Something a Player can aim at or tap: another Player or a Pot. */
export const target = v.union(
  v.object({ kind: v.literal("player"), playerId: v.id("players") }),
  v.object({ kind: v.literal("pot"), potId: v.id("pots") }),
);

export const transferKind = v.union(
  v.literal("send"), // a Player sending their own Chips
  v.literal("starting"), // Starting Chips handed out when the Room goes In Play
  v.literal("award"), // Host: Pot -> Player
  v.literal("bank"), // Host: Bank -> anyone, or anyone -> Bank
  v.literal("correction"), // Host: any holder -> any holder
  v.literal("reversal"), // Host: undoes a specific earlier Transfer
  v.literal("leave"), // a leaving Player's Chips returning to the Bank
  v.literal("removal"), // a removed Player's Chips returning to the Bank
);

/** Where a card is. A Hand belongs to one Player (cards.playerId). */
export const cardPlace = v.union(v.literal("deck"), v.literal("hand"), v.literal("board"), v.literal("muck"));

export const cardMoveKind = v.union(
  v.literal("deal"), // Host: cards from the Deck to chosen Players' Hands, face down
  v.literal("board"), // Host: cards from the Deck to the Board, face up
  v.literal("fold"), // a Player's whole Hand to the Muck
  v.literal("show"), // a Player turning their whole Hand face up
  v.literal("showAll"), // Host: every Hand with cards turned face up
  v.literal("shuffle"), // Host: every card back to the Deck in a new order
  v.literal("reversal"), // Host: undoes a Fold (or a Reversal of one)
  v.literal("leave"), // a leaving Player's Hand going to the Muck
  v.literal("removal"), // a removed Player's Hand going to the Muck
);

/** Cards turned face up by a move: the Board's (playerId unset) or a Player's shown Hand. */
export const faceUpCards = v.object({ playerId: v.optional(v.id("players")), cards: v.array(v.string()) });

export default defineSchema({
  rooms: defineTable({
    code: v.string(),
    stage,
    /** Unset only for the moment between creating the Room and its Host. */
    hostPlayerId: v.optional(v.id("players")),
    startingChips: v.number(),
    /** Clockwise, active Players only. Rooms are small, so a bounded array is fine. */
    seatingOrder: v.array(v.id("players")),
    endedAt: v.optional(v.number()),
    /** The client's id for the New Room request, so a double tap or retry returns this Room. */
    createRequestId: v.optional(v.string()),
    /** Host, Lobby: whether the Room uses a Deck. Unset means off. */
    cardsEnabled: v.optional(v.boolean()),
    /** Host, Lobby: whether the Room uses Chips. Unset means on, as Rooms were before Cards. */
    chipsEnabled: v.optional(v.boolean()),
    /** Host, Lobby: add 2 Jokers to the Deck. */
    jokers: v.optional(v.boolean()),
    /** Counts Shuffles (the Deck made at Start is 1), so a Fold can't be reversed after the next. */
    cardEpoch: v.optional(v.number()),
  })
    .index("by_code_and_stage", ["code", "stage"])
    .index("by_createRequestId", ["createRequestId"]),

  players: defineTable({
    roomId: v.id("rooms"),
    /** Secret bearer token from the device's localStorage. Never return it from a query. */
    deviceId: v.string(),
    name: v.string(),
    color: v.string(),
    chips: v.number(),
    status: v.union(v.literal("active"), v.literal("left"), v.literal("removed")),
    /**
     * room.cardEpoch when this Player last Folded, for their Hand's "Folded" hint. Cleared by a
     * Deal to them or a Fold Reversal; a Shuffle changes cardEpoch, so it stops matching.
     */
    foldedEpoch: v.optional(v.number()),
  })
    .index("by_roomId_and_status", ["roomId", "status"])
    .index("by_roomId_and_deviceId_and_status", ["roomId", "deviceId", "status"])
    .index("by_deviceId_and_status", ["deviceId", "status"]),

  pots: defineTable({
    roomId: v.id("rooms"),
    name: v.string(),
    chips: v.number(),
    /** Chips each Player has put in since the Pot was last empty. */
    contributions: v.record(v.string(), v.number()),
    closed: v.optional(v.boolean()),
  }).index("by_roomId", ["roomId"]),

  /** The Activity feed. Append-only: a Reversal is a new row pointing at the old one. */
  transfers: defineTable({
    roomId: v.id("rooms"),
    /**
     * The entry's number in the Room's Activity, shared with cardMoves (lib/activitySeq.ts).
     * Optional only for rows from before it existed (see activity.backfillSeq).
     */
    seq: v.optional(v.number()),
    kind: transferKind,
    from: holder,
    to: holder,
    amount: v.number(),
    byPlayerId: v.optional(v.id("players")),
    reversesId: v.optional(v.id("transfers")),
    /** When this Transfer emptied a Pot, its Contributions beforehand, so a Reversal can restore them. */
    potContributionsBefore: v.optional(v.record(v.string(), v.number())),
    /**
     * The exact changes this Transfer made to Pot Contributions (including a reset when it
     * emptied a Pot), so a Reversal can apply the opposite, and a Reversal of a Reversal too.
     */
    contributionChanges: v.optional(
      v.array(v.object({ potId: v.id("pots"), playerId: v.id("players"), delta: v.number() })),
    ),
  })
    .index("by_roomId_and_seq", ["roomId", "seq"])
    .index("by_reversesId", ["reversesId"]),

  /**
   * One row per card in a Room's Deck (at most 54). Secret: a card's identity is only ever
   * sent to its holder unless it's face up (the Board, or a shown Hand). Never return a hidden
   * card's _id either, or a client could follow it from a face-up place into a hidden one.
   */
  cards: defineTable({
    roomId: v.id("rooms"),
    card: v.string(), // a CardCode from lib/deck.ts, e.g. "AS", "10H", "RJ"
    place: cardPlace,
    playerId: v.optional(v.id("players")), // the holder, when place is "hand"
    /** Order within its place: the Deck's top is the lowest; Hands and the Board in arrival order. */
    position: v.number(),
    faceUp: v.boolean(),
  }).index("by_roomId", ["roomId"]),

  /** Card moves in Activity, alongside transfers. Append-only, like transfers. */
  cardMoves: defineTable({
    roomId: v.id("rooms"),
    /** The entry's number in the Room's Activity, shared with transfers (lib/activitySeq.ts). */
    seq: v.optional(v.number()),
    kind: cardMoveKind,
    byPlayerId: v.optional(v.id("players")),
    /** The Player whose Hand this is about (fold, show, reversal, leave, removal). */
    playerId: v.optional(v.id("players")),
    /** How many cards moved or turned over. */
    count: v.number(),
    /** deal: the Players dealt in, in the order they got their first card, and how many each. */
    dealtTo: v.optional(v.array(v.id("players"))),
    perPlayer: v.optional(v.number()),
    /** Public: cards this move turned face up (board, show, showAll). */
    faceUp: v.optional(v.array(faceUpCards)),
    /** board: the whole Board after this Deal, in order. Public, since it's all face up. */
    board: v.optional(v.array(v.string())),
    reversesId: v.optional(v.id("cardMoves")),
    /** room.cardEpoch when this happened. A Fold is reversible only while it's unchanged. */
    epoch: v.number(),
    /**
     * Private, never returned: the cards a fold or reversal moved and whether each was face up
     * before, so a Reversal can put the same cards back as they were.
     */
    moved: v.optional(v.array(v.object({ cardId: v.id("cards"), faceUp: v.boolean() }))),
    /** Private: where a fold or reversal put those cards, so its Reversal knows where to take them. */
    into: v.optional(v.union(v.literal("hand"), v.literal("muck"))),
  })
    .index("by_roomId_and_seq", ["roomId", "seq"])
    .index("by_reversesId", ["reversesId"]),

  /** The heading a Player's phone pointed along to face a Target, locked by that Player. */
  bearings: defineTable({
    roomId: v.id("rooms"),
    fromPlayerId: v.id("players"),
    target,
    targetKey: v.string(), // "player:<id>" or "pot:<id>", for the unique lookup index
    heading: v.number(), // degrees clockwise from magnetic north, 0-360
  })
    .index("by_roomId", ["roomId"])
    .index("by_fromPlayerId_and_targetKey", ["fromPlayerId", "targetKey"]),
});
