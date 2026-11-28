import { describe, expect, it } from "vitest";
import { anyFaceDown, canDealToBoard, cardCounts, dealButton, dealTo, dealtMessage, MAX_DEAL, stepCount } from "./dealTray";

const table = { deckCount: 37, muckCount: 2, board: ["7H", "8C", "KD"], hands: [{ cards: [null, null] }] };

describe("cardCounts", () => {
  it("shows only counts", () => {
    expect(cardCounts(table)).toBe("Deck 37 · Board 3 · Muck 2");
  });
});

describe("stepCount", () => {
  it("never goes below 1 or above the biggest Deck", () => {
    expect(stepCount(2, 1)).toBe(3);
    expect(stepCount(1, -1)).toBe(1);
    expect(stepCount(MAX_DEAL, 1)).toBe(MAX_DEAL);
  });
});

describe("dealTo", () => {
  const seated = ["ann", "ben", "sam"];
  it("ticks everyone by default, in Seating Order", () => {
    expect(dealTo(seated, new Set())).toEqual(["ann", "ben", "sam"]);
  });
  it("leaves out whoever the Host unticked, and keeps new arrivals ticked", () => {
    expect(dealTo([...seated, "new"], new Set(["ben"]))).toEqual(["ann", "sam", "new"]);
  });
});

describe("dealButton", () => {
  it("names the result", () => {
    expect(dealButton(2, 5, 52)).toEqual({ label: "Deal 2 to 5 Players", disabled: false, reason: null });
    expect(dealButton(1, 1, 52).label).toBe("Deal 1 to 1 Player");
  });
  it("is disabled with nobody ticked", () => {
    expect(dealButton(2, 0, 52)).toEqual({ label: "Tick someone to deal to", disabled: true, reason: null });
  });
  it("allows a Deal that empties the Deck exactly", () => {
    expect(dealButton(2, 5, 10).disabled).toBe(false);
  });
  it("is disabled with the reason when the Deck is short", () => {
    expect(dealButton(2, 5, 3)).toEqual({
      label: "Deal 2 to 5 Players",
      disabled: true,
      reason: "Only 3 left in the Deck. That Deal needs 10. Shuffle first, or deal fewer.",
    });
    expect(dealButton(1, 2, 0).reason).toBe("The Deck is empty. That Deal needs 2. Shuffle first, or deal fewer.");
  });
});

describe("canDealToBoard", () => {
  it("needs the cards in the Deck", () => {
    expect(canDealToBoard(3, 3)).toBe(true);
    expect(canDealToBoard(3, 2)).toBe(false);
  });
});

describe("anyFaceDown", () => {
  it("is true while some Hand has a face-down card", () => {
    expect(anyFaceDown(table)).toBe(true);
    expect(anyFaceDown({ ...table, hands: [{ cards: ["AS", "KS"] }] })).toBe(false);
    expect(anyFaceDown({ ...table, hands: [] })).toBe(false);
  });
});

describe("dealtMessage", () => {
  it("confirms what happened", () => {
    expect(dealtMessage(2, 5)).toBe("Dealt 2 to 5 Players.");
  });
});
