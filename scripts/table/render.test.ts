import { expect, test } from "vitest";
import { renderLook, type LookInput } from "./render.ts";

const base: LookInput = {
  room: { code: "K7QM", stage: "inPlay", seatingOrder: ["h", "a", "b"], hostPlayerId: "h", cardsEnabled: true, chipsEnabled: true },
  me: { _id: "a", name: "Alice" },
  players: [
    { _id: "h", name: "Host", chips: 900, status: "active" },
    { _id: "a", name: "Alice", chips: 950, status: "active" },
    { _id: "b", name: "Bob", chips: 1000, status: "active" },
    { _id: "x", name: "Gone", chips: 0, status: "left" },
  ],
  pots: [{ _id: "p", name: "Pot", chips: 150, contributions: { h: 100, a: 50 } }],
  table: {
    deckCount: 43,
    muckCount: 0,
    board: ["7H", "8C", "KD"],
    hands: [
      { playerId: "h", count: 2, cards: [null, null] },
      { playerId: "a", count: 2, cards: [null, null] },
      { playerId: "b", count: 2, cards: ["AS", "KS"] },
    ],
    myHand: [
      { card: "10H", faceUp: false },
      { card: "QD", faceUp: false },
    ],
    folded: false,
  },
  activity: [
    { type: "cards", kind: "fold", playerId: "b", count: 0, dealtTo: null, perPlayer: null, faceUp: [], reversesId: null, seq: 9 },
  ],
};

test("the table from one Player's seat", () => {
  expect(renderLook(base)).toBe(
    [
      "Room K7QM · In Play · Cards + Chips · seen by Alice",
      "Seating (clockwise):",
      "  Host (Host): 900 chips, 2 cards",
      "  Alice (you): 950 chips, 2 cards",
      "  Bob: 1000 chips, shows A♠ K♠",
      "Board: 7♥ 8♣ K♦ · Deck 43 · Muck 0",
      "Your Hand: 10♥ Q♦",
      "Pots: Pot 150 (Host 100, Alice 50)",
      "Activity (newest first):",
      "  #9 Bob folded",
    ].join("\n"),
  );
});

test("Chips off and Cards off leave their lines out, and Away shows when known", () => {
  const text = renderLook({
    ...base,
    room: { ...base.room, chipsEnabled: false },
    table: { ...base.table!, myHand: [], folded: true },
    activity: [],
    online: new Set(["h", "a"]),
  });
  expect(text).toContain("  Bob (Away): shows A♠ K♠");
  expect(text).toContain("Your Hand: folded");
  expect(text).not.toContain("chips");
  expect(text).not.toContain("Pots");
  expect(renderLook({ ...base, table: null })).not.toContain("Board");
});
