import { describe, expect, it } from "vitest";
import { cardLabel } from "../../convex/lib/deck.ts";
import { cardFace, fanLayout, handControls, RAIL_FAN, seatCardsLabel } from "./hand";

describe("cardFace", () => {
  it("reads ranks, suits and colour", () => {
    expect(cardFace("AS")).toEqual({ rank: "A", suit: "♠", red: false, label: "Ace of spades" });
    expect(cardFace("10H")).toEqual({ rank: "10", suit: "♥", red: true, label: "10 of hearts" });
    expect(cardFace("QD").red).toBe(true);
    expect(cardFace("7C").red).toBe(false);
  });
  it("draws Jokers as a star in their colour", () => {
    expect(cardFace("RJ")).toEqual({ rank: "★", suit: "", red: true, label: "Red Joker" });
    expect(cardFace("BJ")).toMatchObject({ red: false, label: "Black Joker" });
  });
  it("doesn't throw on a bad code", () => {
    expect(cardFace("ZZ").rank).toBe("?");
  });
});

describe("fanLayout", () => {
  it("is empty with no cards", () => {
    expect(fanLayout(0, RAIL_FAN)).toEqual({ cards: [], width: 0 });
  });
  it("lays one card flat", () => {
    expect(fanLayout(1, RAIL_FAN)).toEqual({ cards: [{ x: 0, rotate: 0 }], width: 46 });
  });
  it("overlaps two cards by 16px and tilts them ±5°, as in the mockup", () => {
    expect(fanLayout(2, RAIL_FAN)).toEqual({
      cards: [
        { x: 0, rotate: -5 },
        { x: 30, rotate: 5 },
      ],
      width: 76,
    });
  });
  it("overlaps bigger Hands more so the fan stays within maxWidth", () => {
    for (const n of [4, 5, 7, 13]) {
      const fan = fanLayout(n, RAIL_FAN);
      expect(fan.width).toBeLessThanOrEqual(RAIL_FAN.maxWidth);
      expect(fan.cards[0]!.rotate).toBe(-5);
      expect(fan.cards[n - 1]!.rotate).toBe(5);
      const xs = fan.cards.map((c) => c.x);
      expect(xs).toEqual([...xs].sort((a, b) => a - b));
    }
  });
  it("keeps the usual overlap when there's room", () => {
    expect(fanLayout(3, RAIL_FAN).cards.map((c) => c.x)).toEqual([0, 30, 60]);
  });
});

describe("handControls", () => {
  const down = [
    { card: "AS", faceUp: false },
    { card: "KS", faceUp: false },
  ];
  const up = down.map((c) => ({ ...c, faceUp: true }));
  const base = { folded: false, showArmed: false, busy: false };

  it("with no cards: nothing to do", () => {
    const c = handControls({ ...base, hand: [] });
    expect(c.hint).toBe("No cards yet");
    expect(c.canPeek).toBe(false);
    expect(c.fold.disabled).toBe(true);
    expect(c.show.disabled).toBe(true);
  });
  it("after Folding says so", () => {
    expect(handControls({ ...base, hand: [], folded: true }).hint).toBe("Folded");
  });
  it("holding face-down cards: peek, Fold or Show", () => {
    const c = handControls({ ...base, hand: down });
    expect(c.hint).toBe("Hold to peek");
    expect(c.canPeek).toBe(true);
    expect(c.fold).toEqual({ label: "Fold", disabled: false });
    expect(c.show).toEqual({ label: "Show", disabled: false });
  });
  it("asks for a second tap on Show", () => {
    expect(handControls({ ...base, hand: down, showArmed: true }).show).toEqual({ label: "Show?", disabled: false });
  });
  it("once Shown: the cards stay up, Show is done, Fold still works", () => {
    const c = handControls({ ...base, hand: up, showArmed: true });
    expect(c.hint).toBe("Shown to everyone");
    expect(c.canPeek).toBe(false);
    expect(c.show).toEqual({ label: "Shown", disabled: true });
    expect(c.fold.disabled).toBe(false);
  });
  it("a new card dealt after Showing can be peeked at and Shown", () => {
    const c = handControls({ ...base, hand: [...up, { card: "2C", faceUp: false }] });
    expect(c.hint).toBe("Hold to peek");
    expect(c.canPeek).toBe(true);
    expect(c.show.disabled).toBe(false);
  });
  it("a fresh Deal wins over an old Fold", () => {
    expect(handControls({ ...base, hand: down, folded: true }).hint).toBe("Hold to peek");
  });
  it("disables both while a request is in flight", () => {
    const c = handControls({ ...base, hand: down, busy: true });
    expect(c.fold.disabled).toBe(true);
    expect(c.show.disabled).toBe(true);
  });
});

describe("seatCardsLabel", () => {
  it("counts face-down cards and names Shown ones", () => {
    expect(seatCardsLabel([], cardLabel)).toBe("");
    expect(seatCardsLabel([null], cardLabel)).toBe("holds 1 card");
    expect(seatCardsLabel([null, null], cardLabel)).toBe("holds 2 cards");
    expect(seatCardsLabel(["AS", "KS"], cardLabel)).toBe("showed A♠ K♠");
  });
});
