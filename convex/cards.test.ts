/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const HOST = "device-host-1";
const ALICE = "device-alice-1";
const BOB = "device-bob-1";

/** A Room made the real way, with Cards on, the Host, Alice and Bob seated, then Started. */
async function setup(opts: { jokers?: boolean; chips?: boolean; start?: boolean } = {}) {
  const t = convexTest(schema, modules);
  const { roomId, playerId: host, code } = await t.mutation(api.rooms.createRoom, { deviceId: HOST, name: "Host" });
  const { playerId: alice } = await t.mutation(api.rooms.joinRoom, { deviceId: ALICE, code, name: "Alice" });
  const { playerId: bob } = await t.mutation(api.rooms.joinRoom, { deviceId: BOB, code, name: "Bob" });
  await t.mutation(api.rooms.setFeatures, {
    deviceId: HOST,
    roomId,
    cardsEnabled: true,
    chipsEnabled: opts.chips ?? true,
    jokers: opts.jokers ?? false,
  });
  if (opts.start !== false) await t.mutation(api.rooms.startRoom, { deviceId: HOST, roomId });
  const as = (deviceId: string) => ({ deviceId, roomId });
  const view = (deviceId: string) => t.query(api.cards.table, as(deviceId));
  const feed = (deviceId: string) => t.query(api.activity.feed, as(deviceId));
  const cards = () => t.run((ctx) => ctx.db.query("cards").withIndex("by_roomId", (q) => q.eq("roomId", roomId)).collect());
  const handOf = async (playerId: Id<"players">) =>
    (await cards())
      .filter((c) => c.place === "hand" && c.playerId === playerId)
      .sort((a, b) => a.position - b.position)
      .map((c) => c.card);
  return { t, roomId, host, alice, bob, as, view, feed, cards, handOf };
}

/** Every string anywhere in a query result. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe("settings", () => {
  test("Chips is on and Cards off by default, and only the Host sets them in the Lobby", async () => {
    const t = convexTest(schema, modules);
    const { roomId, code } = await t.mutation(api.rooms.createRoom, { deviceId: HOST, name: "Host" });
    await t.mutation(api.rooms.joinRoom, { deviceId: ALICE, code, name: "Alice" });
    const r = (await t.query(api.rooms.getRoom, { deviceId: HOST, roomId }))!.room;
    expect(r).toMatchObject({ cardsEnabled: false, chipsEnabled: true, jokers: false });
    await expect(t.mutation(api.rooms.setFeatures, { deviceId: ALICE, roomId, cardsEnabled: true })).rejects.toThrow(
      /Only the Host/,
    );
    await expect(
      t.mutation(api.rooms.setFeatures, { deviceId: HOST, roomId, chipsEnabled: false }),
    ).rejects.toThrow(/Turn on Cards, Chips or both/);
    await t.mutation(api.rooms.setFeatures, { deviceId: HOST, roomId, cardsEnabled: true, jokers: true });
    await t.mutation(api.rooms.setFeatures, { deviceId: HOST, roomId, chipsEnabled: false });
    const after = (await t.query(api.rooms.getRoom, { deviceId: ALICE, roomId }))!.room;
    expect(after).toMatchObject({ cardsEnabled: true, chipsEnabled: false, jokers: true });
    await t.mutation(api.rooms.startRoom, { deviceId: HOST, roomId });
    await expect(t.mutation(api.rooms.setFeatures, { deviceId: HOST, roomId, jokers: false })).rejects.toThrow(
      /Lobby/,
    );
  });

  test("with Cards off there's no Deck and card mutations refuse", async () => {
    const t = convexTest(schema, modules);
    const { roomId } = await t.mutation(api.rooms.createRoom, { deviceId: HOST, name: "Host" });
    await t.mutation(api.rooms.startRoom, { deviceId: HOST, roomId });
    expect(await t.query(api.cards.table, { deviceId: HOST, roomId })).toBeNull();
    await expect(t.mutation(api.cards.dealToBoard, { deviceId: HOST, roomId, count: 1 })).rejects.toThrow(
      /Cards is turned off/,
    );
  });

  test("with Chips off there are no Starting Chips and Chips mutations refuse", async () => {
    const s = await setup({ chips: false });
    const room = (await s.t.query(api.rooms.getRoom, { deviceId: HOST, roomId: s.roomId }))!;
    expect(room.players.every((p) => p.chips === 0)).toBe(true);
    await expect(
      s.t.mutation(api.chips.bankGive, { ...s.as(HOST), to: { kind: "player", playerId: s.alice }, amount: 5 }),
    ).rejects.toThrow(/Chips is turned off/);
    await expect(s.t.mutation(api.chips.createPot, { ...s.as(HOST), name: "Side" })).rejects.toThrow(
      /Chips is turned off/,
    );
  });
});

describe("Start", () => {
  test("makes a shuffled Deck of 52 with every Hand empty", async () => {
    const s = await setup();
    const cards = await s.cards();
    expect(cards).toHaveLength(52);
    expect(new Set(cards.map((c) => c.card)).size).toBe(52);
    expect(cards.every((c) => c.place === "deck" && !c.faceUp)).toBe(true);
    expect(await s.view(ALICE)).toEqual({ deckCount: 52, muckCount: 0, board: [], hands: [], myHand: [], folded: false });
  });

  test("adds 2 Jokers when asked", async () => {
    const s = await setup({ jokers: true });
    const cards = (await s.cards()).map((c) => c.card);
    expect(cards).toHaveLength(54);
    expect(cards).toEqual(expect.arrayContaining(["RJ", "BJ"]));
  });

  test("shuffles: two Rooms don't get the same order", async () => {
    const a = await setup();
    const b = await setup();
    const order = async (s: typeof a) =>
      (await s.cards()).sort((x, y) => x.position - y.position).map((c) => c.card).join();
    expect(await order(a)).not.toEqual(await order(b));
  });
});

describe("deal", () => {
  test("one at a time clockwise from the Host's left, adding to existing Hands", async () => {
    const s = await setup();
    const top = (await s.cards()).sort((a, b) => a.position - b.position).map((c) => c.card);
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.host, s.alice, s.bob], count: 2 });
    // Seating: Host, Alice, Bob. Dealing starts at Alice.
    expect(await s.handOf(s.alice)).toEqual([top[0], top[3]]);
    expect(await s.handOf(s.bob)).toEqual([top[1], top[4]]);
    expect(await s.handOf(s.host)).toEqual([top[2], top[5]]);
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.bob], count: 1 });
    expect(await s.handOf(s.bob)).toEqual([top[1], top[4], top[6]]);
    const v = (await s.view(ALICE))!;
    expect(v.deckCount).toBe(45);
    expect(v.hands).toEqual([
      { playerId: s.host, count: 2, cards: [null, null] },
      { playerId: s.alice, count: 2, cards: [null, null] },
      { playerId: s.bob, count: 3, cards: [null, null, null] },
    ]);
    expect(v.myHand).toEqual([
      { card: top[0], faceUp: false },
      { card: top[3], faceUp: false },
    ]);
    const [entry] = await s.feed(BOB);
    expect(entry).toMatchObject({ type: "cards", kind: "deal", count: 1, dealtTo: [s.bob], perPlayer: 1 });
  });

  test("is Host only, and refuses a short Deck without dealing any", async () => {
    const s = await setup();
    await expect(
      s.t.mutation(api.cards.deal, { ...s.as(ALICE), playerIds: [s.alice], count: 1 }),
    ).rejects.toThrow(/Only the Host/);
    await expect(
      s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.host, s.alice, s.bob], count: 18 }),
    ).rejects.toThrow(/only has 52/);
    expect((await s.view(HOST))!.deckCount).toBe(52);
    for (const count of [0, -1, 1.5, NaN, 55]) {
      await expect(s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count })).rejects.toThrow();
    }
    await expect(s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [], count: 1 })).rejects.toThrow();
    await expect(
      s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice, s.alice], count: 1 }),
    ).rejects.toThrow();
  });

  test("refuses Players not in the Room, and deals to Away Players", async () => {
    const s = await setup();
    await s.t.mutation(api.rooms.leaveRoom, s.as(BOB));
    await expect(s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.bob], count: 1 })).rejects.toThrow(
      /isn't in this Room/,
    );
    // Away is presence only: a Player with no live device is still seated and can be dealt to.
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    expect(await s.handOf(s.alice)).toHaveLength(2);
  });
});

describe("dealToBoard", () => {
  test("deals face up, named in Activity", async () => {
    const s = await setup();
    const top = (await s.cards()).sort((a, b) => a.position - b.position).map((c) => c.card);
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 3 });
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 1 });
    expect((await s.view(BOB))!.board).toEqual(top.slice(0, 4));
    const feed = await s.feed(BOB);
    expect(feed[0]).toMatchObject({
      kind: "board",
      faceUp: [{ playerId: null, cards: [top[3]] }],
      board: top.slice(0, 4),
    });
    expect(feed[1]).toMatchObject({
      kind: "board",
      faceUp: [{ playerId: null, cards: top.slice(0, 3) }],
      board: top.slice(0, 3),
    });
    await expect(s.t.mutation(api.cards.dealToBoard, { ...s.as(ALICE), count: 1 })).rejects.toThrow(/Only the Host/);
    await expect(s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 49 })).rejects.toThrow(/only has 48/);
  });
});

describe("privacy", () => {
  test("no hidden card reaches another Player or the Host, through any query", async () => {
    const s = await setup({ jokers: true });
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.host, s.alice, s.bob], count: 2 });
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 3 });
    await s.t.mutation(api.cards.fold, s.as(BOB)); // Bob's cards now in the Muck
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.bob], count: 1 });

    const all = await s.cards();
    const board = new Set(all.filter((c) => c.place === "board").map((c) => c.card));
    const cardCodes = new Set(all.map((c) => c.card));
    const cardIds = new Set(all.map((c) => c._id as string));

    for (const [deviceId, playerId] of [
      [HOST, s.host],
      [ALICE, s.alice],
      [BOB, s.bob],
    ] as const) {
      const own = new Set(await s.handOf(playerId));
      const results = [
        await s.view(deviceId),
        await s.feed(deviceId),
        await s.t.query(api.rooms.getRoom, { deviceId, roomId: s.roomId }),
      ];
      const seen = strings(results);
      for (const str of seen) {
        expect(cardIds.has(str), `card _id sent to ${deviceId}`).toBe(false);
        if (cardCodes.has(str)) {
          expect(board.has(str) || own.has(str), `${str} sent to ${deviceId}`).toBe(true);
        }
      }
    }
    const hostView = (await s.view(HOST))!;
    expect(hostView.hands.find((h) => h.playerId === s.alice)!.cards).toEqual([null, null]);
    expect(hostView.muckCount).toBe(2);
  });

  test("someone not in the Room sees nothing", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    expect(await s.view("device-stranger-1")).toBeNull();
    expect(await s.feed("device-stranger-1")).toEqual([]);
  });
});

describe("show", () => {
  test("a Player turns their whole Hand face up for everyone", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice, s.bob], count: 2 });
    const hand = await s.handOf(s.alice);
    await s.t.mutation(api.cards.show, s.as(ALICE));
    const v = (await s.view(BOB))!;
    expect(v.hands.find((h) => h.playerId === s.alice)!.cards).toEqual(hand);
    expect(v.hands.find((h) => h.playerId === s.bob)!.cards).toEqual([null, null]);
    expect((await s.feed(BOB))[0]).toMatchObject({ kind: "show", playerId: s.alice, faceUp: [{ playerId: s.alice, cards: hand }] });
    await expect(s.t.mutation(api.cards.show, s.as(ALICE))).rejects.toThrow(/already face up/);
    await expect(s.t.mutation(api.cards.show, s.as(HOST))).rejects.toThrow(/no cards/);
  });

  test("showAll is Host only and turns over every Hand still holding cards", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.host, s.alice, s.bob], count: 2 });
    await s.t.mutation(api.cards.fold, s.as(BOB));
    await expect(s.t.mutation(api.cards.showAll, s.as(ALICE))).rejects.toThrow(/Only the Host/);
    await s.t.mutation(api.cards.showAll, s.as(HOST));
    const v = (await s.view(BOB))!;
    expect(v.hands.map((h) => h.playerId)).toEqual([s.host, s.alice]);
    expect(v.hands.flatMap((h) => h.cards).every((c) => c !== null)).toBe(true);
    expect(v.muckCount).toBe(2);
    const entry = (await s.feed(BOB))[0]!;
    expect(entry).toMatchObject({ kind: "showAll", count: 4 });
    expect(entry.type === "cards" && entry.faceUp.map((f) => f.playerId)).toEqual([s.host, s.alice]);
    await expect(s.t.mutation(api.cards.showAll, s.as(HOST))).rejects.toThrow(/no face-down/);
  });
});

describe("fold and its Reversal", () => {
  test("Fold mucks the whole Hand, unnamed in Activity", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    await s.t.mutation(api.cards.fold, s.as(ALICE));
    expect(await s.handOf(s.alice)).toEqual([]);
    expect((await s.view(ALICE))!.muckCount).toBe(2);
    const [entry] = await s.feed(HOST);
    expect(entry).toMatchObject({ kind: "fold", playerId: s.alice, count: 2, faceUp: [], reversible: true });
    await expect(s.t.mutation(api.cards.fold, s.as(ALICE))).rejects.toThrow(/no cards/);
  });

  test("the Host puts the same cards back, and can reverse the Reversal", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    const hand = await s.handOf(s.alice);
    const foldId = await s.t.mutation(api.cards.fold, s.as(ALICE));
    await expect(s.t.mutation(api.cards.reverse, { ...s.as(ALICE), moveId: foldId })).rejects.toThrow(/Only the Host/);
    const revId = await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: foldId });
    expect(await s.handOf(s.alice)).toEqual(hand);
    expect((await s.view(BOB))!.hands).toEqual([{ playerId: s.alice, count: 2, cards: [null, null] }]);
    await expect(s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: foldId })).rejects.toThrow(/already/);
    const feed = await s.feed(HOST);
    expect(feed[0]).toMatchObject({ kind: "reversal", reversesId: foldId, playerId: s.alice, reversible: true });
    expect(feed[1]).toMatchObject({ kind: "fold", reversedById: revId, reversible: false });
    await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: revId });
    expect(await s.handOf(s.alice)).toEqual([]);
    expect((await s.view(BOB))!.muckCount).toBe(2);
  });

  test("restores shown cards face up, and adds them after cards dealt since", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    const hand = await s.handOf(s.alice);
    await s.t.mutation(api.cards.show, s.as(ALICE));
    const foldId = await s.t.mutation(api.cards.fold, s.as(ALICE));
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 1 });
    await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: foldId });
    expect((await s.view(BOB))!.hands[0]!.cards).toEqual([null, ...hand]);
  });

  test("is refused after a Shuffle", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    const foldId = await s.t.mutation(api.cards.fold, s.as(ALICE));
    await s.t.mutation(api.cards.shuffle, s.as(HOST));
    expect((await s.feed(HOST))[1]).toMatchObject({ kind: "fold", reversible: false });
    await expect(s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: foldId })).rejects.toThrow(/after a Shuffle/);
  });

  test("the caller's view remembers a Fold, private to them, until a Reversal, Deal or Shuffle", async () => {
    const s = await setup();
    const folded = async (deviceId: string) => (await s.view(deviceId))!.folded;
    expect(await folded(ALICE)).toBe(false);
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice, s.bob], count: 2 });
    const foldId = await s.t.mutation(api.cards.fold, s.as(ALICE));
    // A fresh query, as after a reload, still says Folded; nobody else is told.
    expect(await folded(ALICE)).toBe(true);
    expect(await folded(BOB)).toBe(false);
    expect(await folded(HOST)).toBe(false);

    const revId = await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: foldId });
    expect(await folded(ALICE)).toBe(false);
    await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: revId });
    expect(await folded(ALICE)).toBe(true);

    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 1 });
    expect(await folded(ALICE)).toBe(false);

    await s.t.mutation(api.cards.fold, s.as(ALICE));
    expect(await folded(ALICE)).toBe(true);
    await s.t.mutation(api.cards.shuffle, s.as(HOST));
    expect(await folded(ALICE)).toBe(false);
  });

  test("a Deal to someone else doesn't clear my Fold", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    await s.t.mutation(api.cards.fold, s.as(ALICE));
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.bob], count: 2 });
    expect((await s.view(ALICE))!.folded).toBe(true);
  });

  test("only Folds can be reversed", async () => {
    const s = await setup();
    const dealId = await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 1 });
    await expect(s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: dealId })).rejects.toThrow(/Only a Fold/);
  });
});

describe("shuffle", () => {
  test("gathers every card into the Deck, face down, in a new order", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.host, s.alice, s.bob], count: 2 });
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 3 });
    await s.t.mutation(api.cards.show, s.as(ALICE));
    await s.t.mutation(api.cards.fold, s.as(BOB));
    const before = (await s.cards()).sort((a, b) => a.position - b.position).map((c) => c.card);
    await expect(s.t.mutation(api.cards.shuffle, s.as(ALICE))).rejects.toThrow(/Only the Host/);
    await s.t.mutation(api.cards.shuffle, s.as(HOST));
    const cards = await s.cards();
    expect(cards.every((c) => c.place === "deck" && !c.faceUp && c.playerId === undefined)).toBe(true);
    const after = cards.sort((a, b) => a.position - b.position).map((c) => c.card);
    expect(new Set(after.map((_, i) => cards[i]!.position)).size).toBe(52);
    expect(after).not.toEqual(before);
    expect(await s.view(BOB)).toEqual({ deckCount: 52, muckCount: 0, board: [], hands: [], myHand: [], folded: false });
    expect((await s.feed(BOB))[0]).toMatchObject({ kind: "shuffle", count: 52 });
  });
});

describe("Leave and Remove", () => {
  test("send the Player's Hand to the Muck", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice, s.bob], count: 2 });
    await s.t.mutation(api.rooms.leaveRoom, s.as(BOB));
    await s.t.mutation(api.rooms.removePlayer, { ...s.as(HOST), playerId: s.alice });
    const v = (await s.view(HOST))!;
    expect(v.hands).toEqual([]);
    expect(v.muckCount).toBe(4);
    const feed = (await s.feed(HOST)).filter((e) => e.type === "cards");
    expect(feed[0]).toMatchObject({ kind: "removal", playerId: s.alice, count: 2, reversible: false });
    expect(feed[1]).toMatchObject({ kind: "leave", playerId: s.bob, count: 2, reversible: false });
  });
});

describe("activity feed", () => {
  test("merges Transfers and card moves, newest first, and respects the limit", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 1 });
    await s.t.mutation(api.chips.send, {
      ...s.as(ALICE),
      to: { kind: "player", playerId: s.bob },
      amount: 10,
    });
    const feed = await s.feed(BOB);
    expect(feed.map((e) => `${e.type}:${e.kind}`)).toEqual([
      "transfer:send",
      "cards:board",
      "transfer:starting",
      "transfer:starting",
      "transfer:starting",
    ]);
    expect(await s.t.query(api.activity.feed, { ...s.as(BOB), limit: 2 })).toHaveLength(2);
  });

  test("numbers every entry from one sequence across Transfers and card moves", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 1 });
    await s.t.mutation(api.chips.send, { ...s.as(ALICE), to: { kind: "player", playerId: s.bob }, amount: 10 });
    await s.t.mutation(api.cards.shuffle, s.as(HOST));
    // Three Starting Chips Transfers, then the Board, the send and the Shuffle.
    expect((await s.feed(BOB)).map((e) => e.seq)).toEqual([6, 5, 4, 3, 2, 1]);
  });

  test("pages past 200 entries by number, and still links Reversals and Folds off the page", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.deal, { ...s.as(HOST), playerIds: [s.alice], count: 2 });
    const foldId = await s.t.mutation(api.cards.fold, s.as(ALICE)); // #5
    const sendId = await s.t.mutation(api.chips.send, {
      ...s.as(ALICE),
      to: { kind: "player", playerId: s.bob },
      amount: 1,
    }); // #6
    for (let i = 0; i < 200; i++) {
      await s.t.mutation(api.chips.send, { ...s.as(BOB), to: { kind: "player", playerId: s.alice }, amount: 1 });
    }
    const undoId = await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: foldId }); // #207
    await s.t.mutation(api.cards.reverse, { ...s.as(HOST), moveId: undoId }); // #208
    await s.t.mutation(api.chips.reverse, { ...s.as(HOST), transferId: sendId }); // #209

    const newest = await s.t.query(api.activity.feed, { ...s.as(HOST), limit: 3 });
    expect(newest.map((e) => e.seq)).toEqual([209, 208, 207]);
    expect(newest[0]).toMatchObject({ type: "transfer", reversesId: sendId, reversesSeq: 6 });
    expect(newest[1]).toMatchObject({ kind: "reversal", reversesSeq: 207, undoesFold: false });
    expect(newest[2]).toMatchObject({ kind: "reversal", reversesSeq: 5, undoesFold: true, reversedBySeq: 208 });

    const older = await s.t.query(api.activity.feed, { ...s.as(HOST), limit: 200, before: 207 });
    expect(older).toHaveLength(200);
    expect(older[0]!.seq).toBe(206);
    const oldest = await s.t.query(api.activity.feed, { ...s.as(HOST), limit: 200, before: older[199]!.seq! });
    expect(oldest.map((e) => e.seq)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(oldest[0]).toMatchObject({ _id: sendId, reversedById: expect.any(String), reversedBySeq: 209 });
    expect(oldest[1]).toMatchObject({ _id: foldId, reversedBySeq: 207, reversible: false });

    const between = await s.t.query(api.activity.feed, { ...s.as(HOST), limit: 200, from: 5, before: 7 });
    expect(between.map((e) => e.seq)).toEqual([6, 5]);
  });

  test("backfillSeq numbers entries from before numbering, oldest first", async () => {
    const s = await setup();
    await s.t.mutation(api.cards.dealToBoard, { ...s.as(HOST), count: 1 });
    await s.t.mutation(api.chips.send, { ...s.as(ALICE), to: { kind: "player", playerId: s.bob }, amount: 10 });
    const before = await s.feed(BOB);
    await s.t.run(async (ctx) => {
      for (const t of await ctx.db.query("transfers").collect()) await ctx.db.patch("transfers", t._id, { seq: undefined });
      for (const m of await ctx.db.query("cardMoves").collect()) await ctx.db.patch("cardMoves", m._id, { seq: undefined });
    });
    expect((await s.feed(BOB)).every((e) => e.seq === null)).toBe(true);
    await s.t.mutation(internal.activity.backfillSeq, {});
    expect(await s.feed(BOB)).toEqual(before);
  });
});
