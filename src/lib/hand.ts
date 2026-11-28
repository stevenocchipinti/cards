// The Play screen's cards UI as pure functions: how a card face reads, how a Hand fans out,
// and what the hint and the Fold and Show buttons say. Terms are in GLOSSARY.md › Cards.
import { parseCard, type CardCode } from "../../convex/lib/deck.ts";

/** One of my cards, as api.cards.table's `myHand` gives it. */
export type MyCard = { card: CardCode; faceUp: boolean };

/** What a card's face shows: a rank (or ★ for a Joker), a suit symbol, and its colour. */
export type CardFace = { rank: string; suit: string; red: boolean; label: string };

const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" } as const;
const SUIT_NAME = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" } as const;
const RANK_NAME: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };

export function cardFace(code: CardCode): CardFace {
  const c = parseCard(code);
  if (!c) return { rank: "?", suit: "", red: false, label: "Unknown card" };
  if (c.joker) return { rank: "★", suit: "", red: c.color === "red", label: `${c.color === "red" ? "Red" : "Black"} Joker` };
  return {
    rank: c.rank,
    suit: SUIT_SYMBOL[c.suit],
    red: c.suit === "H" || c.suit === "D",
    label: `${RANK_NAME[c.rank] ?? c.rank} of ${SUIT_NAME[c.suit]}`,
  };
}

/** Where one card of a fan sits: its left edge in px from the fan's left, and its tilt. */
export type FanCard = { x: number; rotate: number };

/**
 * A Hand fanned out left to right. Two cards overlap by `overlap` px and tilt ±`tilt`°, as in
 * the mockup. Bigger Hands (Omaha, Stud) tilt from -`tilt` to +`tilt` and overlap more, so
 * the fan never gets wider than `maxWidth`.
 */
export function fanLayout(
  n: number,
  { cardWidth, overlap, maxWidth, tilt }: { cardWidth: number; overlap: number; maxWidth: number; tilt: number },
): { cards: FanCard[]; width: number } {
  if (n <= 0) return { cards: [], width: 0 };
  if (n === 1) return { cards: [{ x: 0, rotate: 0 }], width: cardWidth };
  const step = Math.min(cardWidth - overlap, (maxWidth - cardWidth) / (n - 1));
  const cards = Array.from({ length: n }, (_, i) => ({
    x: Math.round(i * step * 10) / 10,
    rotate: Math.round((-tilt + (2 * tilt * i) / (n - 1)) * 10) / 10,
  }));
  return { cards, width: Math.round((cardWidth + (n - 1) * step) * 10) / 10 };
}

/** The rail's Hand: 46×64 cards. */
export const RAIL_FAN = { cardWidth: 46, overlap: 16, maxWidth: 120, tilt: 5 };
/** The small cards under a ring avatar: 24×33. */
export const SEAT_FAN = { cardWidth: 24, overlap: 10, maxWidth: 64, tilt: 6 };
/** A Shown Hand in the ring lies flatter and further apart, so the faces read. */
export const SEAT_SHOWN_FAN = { cardWidth: 24, overlap: 4, maxWidth: 76, tilt: 0 };

/** How long Show stays armed ("Show?") waiting for its second tap. */
export const SHOW_CONFIRM_MS = 3000;

export type HandControls = {
  /** Beside the Hand: "Hold to peek", "Shown to everyone", "Folded" or "No cards yet". */
  hint: string;
  /** Whether pressing the Hand peeks at it: there's at least one face-down card. */
  canPeek: boolean;
  fold: { label: string; disabled: boolean };
  show: { label: string; disabled: boolean };
};

/**
 * The hint and the Fold and Show buttons for my Hand. Fold acts on the first tap (the Host
 * can reverse it). Show can't be undone, so the first tap arms it ("Show?") and a second one
 * within SHOW_CONFIRM_MS shows. `folded` is whether I Folded since my Hand was last dealt.
 */
export function handControls({
  hand,
  folded,
  showArmed,
  busy,
}: {
  hand: readonly MyCard[];
  folded: boolean;
  showArmed: boolean;
  busy: boolean;
}): HandControls {
  const held = hand.length > 0;
  const allShown = held && hand.every((c) => c.faceUp);
  const hint = allShown ? "Shown to everyone" : held ? "Hold to peek" : folded ? "Folded" : "No cards yet";
  return {
    hint,
    canPeek: held && !allShown,
    fold: { label: "Fold", disabled: !held || busy },
    show: {
      label: allShown ? "Shown" : showArmed && held ? "Show?" : "Show",
      disabled: !held || allShown || busy,
    },
  };
}

/** How a ring seat's cards read to a screen reader, e.g. "holds 2 cards" or "showed A♠ K♠". */
export function seatCardsLabel(cards: readonly (string | null)[], label: (code: string) => string): string {
  if (cards.length === 0) return "";
  if (cards.every((c) => c !== null)) return `showed ${cards.map((c) => label(c!)).join(" ")}`;
  return `holds ${cards.length} card${cards.length === 1 ? "" : "s"}`;
}
