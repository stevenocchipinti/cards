import { describe, expect, test } from "vitest";
import { buildDeck, cardLabel, dealOrder, parseCard, secureRandomInt, shuffle } from "./deck";

describe("buildDeck", () => {
  test("has 52 distinct cards, or 54 with Jokers", () => {
    const plain = buildDeck(false);
    expect(plain).toHaveLength(52);
    expect(new Set(plain).size).toBe(52);
    const withJokers = buildDeck(true);
    expect(withJokers).toHaveLength(54);
    expect(withJokers).toContain("RJ");
    expect(withJokers).toContain("BJ");
    for (const c of withJokers) expect(parseCard(c)).not.toBeNull();
  });
});

describe("cards", () => {
  test("parse and label", () => {
    expect(parseCard("10H")).toEqual({ joker: false, rank: "10", suit: "H" });
    expect(parseCard("RJ")).toEqual({ joker: true, color: "red" });
    expect(parseCard("1H")).toBeNull();
    expect(parseCard("AX")).toBeNull();
    expect(cardLabel("7H")).toBe("7♥");
    expect(cardLabel("AS")).toBe("A♠");
    expect(cardLabel("BJ")).toBe("Joker");
  });
});

describe("shuffle", () => {
  test("is a permutation and leaves the input alone", () => {
    const deck = buildDeck(true);
    const copy = [...deck];
    const out = shuffle(deck);
    expect(deck).toEqual(copy);
    expect([...out].sort()).toEqual([...deck].sort());
  });

  test("uses the random source (Fisher–Yates)", () => {
    // Always picking 0 swaps each position with the front in turn.
    expect(shuffle([1, 2, 3, 4], () => 0)).toEqual([2, 3, 4, 1]);
    // Always picking the top leaves the order alone.
    expect(shuffle([1, 2, 3, 4], (n) => n - 1)).toEqual([1, 2, 3, 4]);
  });

  test("secureRandomInt stays in range and covers it", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const r = secureRandomInt(5);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(5);
      seen.add(r);
    }
    expect(seen.size).toBe(5);
    expect(() => secureRandomInt(0)).toThrow();
  });
});

describe("dealOrder", () => {
  const seats = ["h", "a", "b", "c"];
  test("one at a time clockwise from the Host's left", () => {
    expect(dealOrder(seats, seats, "h", 2)).toEqual(["a", "b", "c", "h", "a", "b", "c", "h"]);
  });
  test("skips Players not chosen, and follows the Seating Order not the chosen order", () => {
    expect(dealOrder(seats, ["c", "a"], "h", 2)).toEqual(["a", "c", "a", "c"]);
    expect(dealOrder(seats, ["h", "a", "b", "c"], "b", 1)).toEqual(["c", "h", "a", "b"]);
  });
  test("starts at the first seat when the Host isn't seated", () => {
    expect(dealOrder(seats, seats, undefined, 1)).toEqual(seats);
  });
});
