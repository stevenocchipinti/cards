// The Deck's pure rules: card identity, building a Deck, shuffling and the order of a Deal.
// Pure so they're tested, and shared with the frontend (card faces). Terms are in GLOSSARY.md › Cards.

export const SUITS = ["S", "H", "D", "C"] as const;
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export const JOKERS = ["RJ", "BJ"] as const;

export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];

/** A card's identity as stored and sent, e.g. "AS", "10H", or "RJ"/"BJ" for the red and black Jokers. */
export type CardCode = string;

export type ParsedCard = { joker: false; rank: Rank; suit: Suit } | { joker: true; color: "red" | "black" };

const SUIT_SYMBOL: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };

export function parseCard(code: CardCode): ParsedCard | null {
  if (code === "RJ") return { joker: true, color: "red" };
  if (code === "BJ") return { joker: true, color: "black" };
  const suit = code.slice(-1) as Suit;
  const rank = code.slice(0, -1) as Rank;
  if (!SUITS.includes(suit) || !RANKS.includes(rank)) return null;
  return { joker: false, rank, suit };
}

/** How a card reads in Activity and on screen, e.g. "7♥" or "Joker". */
export function cardLabel(code: CardCode): string {
  const c = parseCard(code);
  if (!c) return "?";
  return c.joker ? "Joker" : `${c.rank}${SUIT_SYMBOL[c.suit]}`;
}

/** Every card in a fresh Deck, in a fixed order: 52, plus 2 Jokers when asked. */
export function buildDeck(jokers: boolean): CardCode[] {
  const cards: CardCode[] = [];
  for (const suit of SUITS) for (const rank of RANKS) cards.push(`${rank}${suit}`);
  if (jokers) cards.push(...JOKERS);
  return cards;
}

/** The most cards a Deck can have. */
export const MAX_DECK = 54;

/** A whole number from 0 to n - 1. */
export type RandomInt = (n: number) => number;

/**
 * An unbiased RandomInt from crypto.getRandomValues, which the Convex runtime seeds on the
 * server. Rejection sampling avoids the modulo bias of `random % n`.
 */
export const secureRandomInt: RandomInt = (n) => {
  if (!Number.isSafeInteger(n) || n < 1 || n > 2 ** 32) throw new Error("n out of range");
  const limit = 2 ** 32 - (2 ** 32 % n);
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < limit) return buf[0]! % n;
  }
};

/** A new random order of `items` (Fisher–Yates). Doesn't change the input. */
export function shuffle<T>(items: readonly T[], randomInt: RandomInt = secureRandomInt): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Who gets each card of a Deal, in order: one card at a time clockwise around the Seating
 * Order, starting with the Player after the Host (the Host's left), `count` rounds. Only the
 * chosen Players are dealt in; those not in the Seating Order are ignored.
 */
export function dealOrder<P>(seatingOrder: readonly P[], chosen: readonly P[], host: P | undefined, count: number): P[] {
  const picked = new Set(chosen);
  const start = host === undefined ? -1 : seatingOrder.indexOf(host);
  const rotated = [...seatingOrder.slice(start + 1), ...seatingOrder.slice(0, start + 1)];
  const round = rotated.filter((p) => picked.has(p));
  const order: P[] = [];
  for (let r = 0; r < count; r++) order.push(...round);
  return order;
}
