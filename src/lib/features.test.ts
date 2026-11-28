import { describe, expect, it } from "vitest";
import { featureSummary, resolveFeatures, toggleCheck, toggled } from "./features";

describe("resolveFeatures", () => {
  it("has Chips on and Cards off when nothing is set", () => {
    expect(resolveFeatures({})).toEqual({ cards: false, chips: true, jokers: false });
  });

  it("follows what's set", () => {
    expect(resolveFeatures({ cardsEnabled: true, chipsEnabled: false, jokers: true })).toEqual({
      cards: true,
      chips: false,
      jokers: true,
    });
  });

  it("ignores Jokers while Cards is off", () => {
    expect(resolveFeatures({ cardsEnabled: false, jokers: true }).jokers).toBe(false);
  });
});

describe("toggleCheck", () => {
  const both = { cards: true, chips: true, jokers: false };
  const chipsOnly = { cards: false, chips: true, jokers: false };
  const cardsOnly = { cards: true, chips: false, jokers: false };

  it("lets either be turned off while both are on", () => {
    expect(toggleCheck(both, "cards").canToggle).toBe(true);
    expect(toggleCheck(both, "chips").canToggle).toBe(true);
  });

  it("won't turn off the last feature that's on", () => {
    expect(toggleCheck(chipsOnly, "chips")).toEqual({ canToggle: false, reason: "Cards, Chips or both must be on" });
    expect(toggleCheck(cardsOnly, "cards").canToggle).toBe(false);
  });

  it("always lets a feature that's off be turned on", () => {
    expect(toggleCheck(chipsOnly, "cards").canToggle).toBe(true);
    expect(toggleCheck(cardsOnly, "chips").canToggle).toBe(true);
  });
});

describe("toggled", () => {
  it("flips just the one feature", () => {
    const f = { cards: false, chips: true, jokers: false };
    expect(toggled(f, "cards")).toEqual({ cardsEnabled: true });
    expect(toggled(f, "chips")).toEqual({ chipsEnabled: false });
  });
});

describe("featureSummary", () => {
  it("names what's on", () => {
    expect(featureSummary({ cards: false, chips: true, jokers: false })).toBe("Chips only");
    expect(featureSummary({ cards: true, chips: false, jokers: false })).toBe("Cards only");
    expect(featureSummary({ cards: true, chips: true, jokers: true })).toBe("Cards (with 2 Jokers) and Chips");
  });
});
