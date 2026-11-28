import { describe, expect, it } from "vitest";
import {
  activityLines,
  activityText,
  cardMoveFinder,
  cardMoveLines,
  type ActivityEntry,
  type ActivityNames,
  type CardMoveEntry,
} from "./activityText";

const names: ActivityNames = {
  players: new Map([
    ["ann", "Ann"],
    ["bob", "Bob"],
    ["sue", "Sue"],
  ]),
  pots: new Map([
    ["main", "Pot"],
    ["side", "Side pot"],
  ]),
};
const ann = { kind: "player", playerId: "ann" } as const;
const bob = { kind: "player", playerId: "bob" } as const;
const sue = { kind: "player", playerId: "sue" } as const;
const pot = { kind: "pot", potId: "main" } as const;
const side = { kind: "pot", potId: "side" } as const;
const bank = { kind: "bank" } as const;
const e = (kind: ActivityEntry["kind"], from: ActivityEntry["from"], to: ActivityEntry["to"], amount: number) => ({
  kind,
  from,
  to,
  amount,
});

describe("activityText", () => {
  it("writes sends as an arrow", () => {
    expect(activityText(e("send", ann, pot, 110), names)).toBe("Ann → Pot 110");
    expect(activityText(e("send", ann, bob, 5), names)).toBe("Ann → Bob 5");
  });
  it("names the Host for Awards, Corrections and Reversals", () => {
    expect(activityText(e("award", pot, bob, 330), names)).toBe("Host awarded Pot 330 to Bob");
    expect(activityText(e("correction", pot, side, 20), names)).toBe("Host corrected: Pot → Side pot 20");
    expect(activityText(e("reversal", pot, ann, 110), names)).toBe("Host reversed: Pot → Ann 110");
  });
  it("shows the Bank both ways", () => {
    expect(activityText(e("bank", bank, sue, 1000), names)).toBe("Bank → Sue 1,000");
    expect(activityText(e("bank", sue, bank, 50), names)).toBe("Sue → Bank 50");
  });
  it("words Starting Chips, Leave and Remove", () => {
    expect(activityText(e("starting", bank, sue, 1000), names)).toBe("Sue got 1,000 Starting Chips");
    expect(activityText(e("leave", bob, bank, 70), names)).toBe("Bob left: 70 back to the Bank");
    expect(activityText(e("removal", bob, bank, 70), names)).toBe("Host removed Bob: 70 back to the Bank");
  });
  it("can call me You", () => {
    expect(activityText(e("send", ann, pot, 1), { ...names, meId: "ann" })).toBe("You → Pot 1");
    expect(activityText(e("starting", bank, ann, 9), { ...names, meId: "ann" })).toBe("You got 9 Starting Chips");
  });
  it("copes with holders it can't name", () => {
    const who = { kind: "player", playerId: "gone" } as const;
    const where = { kind: "pot", potId: "gone" } as const;
    expect(activityText(e("send", who, where, 3), names)).toBe("Someone → a Pot 3");
  });
});

const move = (kind: CardMoveEntry["kind"], fields: Partial<CardMoveEntry> = {}): CardMoveEntry => ({
  kind,
  playerId: null,
  count: 0,
  dealtTo: null,
  perPlayer: null,
  faceUp: [],
  reversesId: null,
  ...fields,
});

describe("cardMoveLines", () => {
  it("never names dealt cards", () => {
    const deal = move("deal", { count: 10, dealtTo: ["ann", "bob", "sue", "x", "y"], perPlayer: 2 });
    expect(cardMoveLines(deal, names)).toEqual(["Host dealt 2 to 5 Players"]);
    expect(cardMoveLines(move("deal", { count: 3, dealtTo: ["bob"], perPlayer: 3 }), names)).toEqual([
      "Host dealt 3 to Bob",
    ]);
  });
  it("names the cards dealt to the Board", () => {
    const board = move("board", { count: 3, faceUp: [{ playerId: null, cards: ["7H", "8C", "KD"] }] });
    expect(cardMoveLines(board, names)).toEqual(["Host dealt 3 to the Board: 7♥ 8♣ K♦"]);
    expect(cardMoveLines(move("board", { count: 1, faceUp: [{ playerId: null, cards: ["10S"] }] }), names)).toEqual([
      "Host dealt 1 to the Board: 10♠",
    ]);
  });
  it("names the whole Board after the Deal, when the entry kept it", () => {
    const flop = move("board", { count: 3, faceUp: [{ playerId: null, cards: ["7H", "8C", "KD"] }], board: ["7H", "8C", "KD"] });
    expect(cardMoveLines(flop, names)).toEqual(["Host dealt the Board: 7♥ 8♣ K♦"]);
    const turn = move("board", { count: 1, faceUp: [{ playerId: null, cards: ["9S"] }], board: ["7H", "8C", "KD", "9S"] });
    expect(cardMoveLines(turn, names)).toEqual(["Host dealt 9♠ · Board: 7♥ 8♣ K♦ 9♠"]);
    // Older entries have no Board kept, and read as before.
    const old = move("board", { count: 1, faceUp: [{ playerId: null, cards: ["9S"] }], board: null });
    expect(cardMoveLines(old, names)).toEqual(["Host dealt 1 to the Board: 9♠"]);
  });
  it("words Fold, Show and Shuffle", () => {
    expect(cardMoveLines(move("fold", { playerId: "sue", count: 2 }), names)).toEqual(["Sue folded"]);
    const show = move("show", { playerId: "sue", count: 2, faceUp: [{ playerId: "sue", cards: ["AS", "KS"] }] });
    expect(cardMoveLines(show, names)).toEqual(["Sue showed A♠ K♠"]);
    expect(cardMoveLines(move("shuffle"), names)).toEqual(["Host shuffled the Deck"]);
  });
  it("gives Everyone Shows one line per Player", () => {
    const all = move("showAll", {
      count: 4,
      faceUp: [
        { playerId: "ann", cards: ["2C", "RJ"] },
        { playerId: "bob", cards: ["QH", "QD"] },
      ],
    });
    expect(cardMoveLines(all, names)).toEqual(["Ann showed 2♣ Joker", "Bob showed Q♥ Q♦"]);
  });
  it("sends a Hand to the Muck on Leave and Remove", () => {
    expect(cardMoveLines(move("leave", { playerId: "bob", count: 2 }), names)).toEqual([
      "Bob left: 2 cards to the Muck",
    ]);
    expect(cardMoveLines(move("removal", { playerId: "bob", count: 1 }), names)).toEqual([
      "Host removed Bob: 1 card to the Muck",
    ]);
  });
  it("says what a Fold Reversal undid, following the chain back to the Fold", () => {
    const page = [
      { _id: "r2", type: "cards" as const, ...move("reversal", { playerId: "sue", count: 2, reversesId: "r1" }) },
      { _id: "r1", type: "cards" as const, ...move("reversal", { playerId: "sue", count: 2, reversesId: "f" }) },
      { _id: "f", type: "cards" as const, ...move("fold", { playerId: "sue", count: 2 }) },
    ];
    const find = cardMoveFinder(page);
    expect(cardMoveLines(page[2]!, names, find)).toEqual(["Sue folded"]);
    expect(cardMoveLines(page[1]!, names, find)).toEqual(["Host reversed Sue's Fold"]);
    expect(cardMoveLines(page[0]!, names, find)).toEqual(["Host folded Sue's Hand again"]);
    expect(cardMoveLines(page[0]!, names)).toEqual(["Host reversed Sue's cards"]);
  });
  it("trusts the server's undoesFold, so a Fold off the page still reads right", () => {
    const undo = move("reversal", { playerId: "sue", reversesId: "gone", undoesFold: true });
    expect(cardMoveLines(undo, names)).toEqual(["Host reversed Sue's Fold"]);
    const redo = move("reversal", { playerId: "sue", reversesId: "gone", undoesFold: false });
    expect(cardMoveLines(redo, names)).toEqual(["Host folded Sue's Hand again"]);
  });
  it("can call me You", () => {
    const me = { ...names, meId: "sue" };
    expect(cardMoveLines(move("fold", { playerId: "sue" }), me)).toEqual(["You folded"]);
    expect(cardMoveLines(move("show", { playerId: "sue", faceUp: [{ playerId: "sue", cards: ["AS"] }] }), me)).toEqual([
      "You showed A♠",
    ]);
    const find = cardMoveFinder([{ _id: "f", type: "cards", ...move("fold", { playerId: "sue" }) }]);
    expect(cardMoveLines(move("reversal", { playerId: "sue", reversesId: "f" }), me, find)).toEqual([
      "Host reversed your Fold",
    ]);
  });
});

describe("activityLines", () => {
  it("narrows on type", () => {
    expect(activityLines({ type: "transfer", ...e("send", ann, pot, 110) }, names)).toEqual(["Ann → Pot 110"]);
    expect(activityLines({ type: "cards", ...move("fold", { playerId: "ann" }) }, names)).toEqual(["Ann folded"]);
  });
});
