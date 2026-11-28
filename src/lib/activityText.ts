// One Activity entry (a Transfer or a card move, see GLOSSARY.md) as short lines a Player can
// read at a glance, e.g. "Ann → Pot 110", "Sam folded" or "Host dealt 3 to the Board: 7♥ 8♣ K♦".
// Pure, so it's tested and shared: the Play screen's ticker shows the last two lines, and the
// Host's Activity log shows all. Only face-up cards are ever named.

import { cardLabel } from "../../convex/lib/deck.ts";

export type ActivityHolder =
  | { kind: "player"; playerId: string }
  | { kind: "pot"; potId: string }
  | { kind: "bank" };

export type ActivityKind =
  | "send"
  | "starting"
  | "award"
  | "bank"
  | "correction"
  | "reversal"
  | "leave"
  | "removal";

/** The fields of a Transfer in api.activity.feed that the text depends on. */
export type ActivityEntry = {
  kind: ActivityKind;
  from: ActivityHolder;
  to: ActivityHolder;
  amount: number;
};

export type ActivityNames = {
  /** Every Player who has been in the Room, including those who Left or were Removed. */
  players: ReadonlyMap<string, string>;
  pots: ReadonlyMap<string, string>;
  /** When given, this Player is written as "You". */
  meId?: string;
};

export function holderName(h: ActivityHolder, names: ActivityNames): string {
  switch (h.kind) {
    case "bank":
      return "Bank";
    case "pot":
      return names.pots.get(h.potId) ?? "a Pot";
    case "player":
      if (names.meId !== undefined && h.playerId === names.meId) return "You";
      return names.players.get(h.playerId) ?? "Someone";
  }
}

export function activityText(entry: ActivityEntry, names: ActivityNames): string {
  const from = holderName(entry.from, names);
  const to = holderName(entry.to, names);
  const n = entry.amount.toLocaleString("en");
  switch (entry.kind) {
    case "send":
    case "bank":
      return `${from} → ${to} ${n}`;
    case "starting":
      return `${to} got ${n} Starting Chips`;
    case "award":
      return `Host awarded ${from} ${n} to ${to}`;
    case "correction":
      return `Host corrected: ${from} → ${to} ${n}`;
    case "reversal":
      return `Host reversed: ${from} → ${to} ${n}`;
    case "leave":
      return `${from} left: ${n} back to the Bank`;
    case "removal":
      return `Host removed ${from}: ${n} back to the Bank`;
  }
}

export type CardMoveKind =
  | "deal"
  | "board"
  | "fold"
  | "show"
  | "showAll"
  | "shuffle"
  | "reversal"
  | "leave"
  | "removal";

/** The fields of a card move in api.activity.feed that the text depends on. */
export type CardMoveEntry = {
  kind: CardMoveKind;
  playerId: string | null;
  count: number;
  dealtTo: ReadonlyArray<string> | null;
  perPlayer: number | null;
  faceUp: ReadonlyArray<{ playerId: string | null; cards: ReadonlyArray<string> }>;
  /** board: the whole Board after the Deal. Missing or null on entries from before it was kept. */
  board?: ReadonlyArray<string> | null;
  reversesId: string | null;
  /** reversal: whether it undoes a Fold (the server follows the chain). Null when unknown. */
  undoesFold?: boolean | null;
};

/** Any entry in api.activity.feed. */
export type FeedEntry = ({ type: "transfer" } & ActivityEntry) | ({ type: "cards" } & CardMoveEntry);

function playerName(playerId: string | null, names: ActivityNames): string {
  return playerId === null ? "Someone" : holderName({ kind: "player", playerId }, names);
}

function cardsText(cards: ReadonlyArray<string>): string {
  return cards.map(cardLabel).join(" ");
}

function cardCount(n: number): string {
  return n === 1 ? "1 card" : `${n.toLocaleString("en")} cards`;
}

/**
 * Whether a Reversal undoes a Fold (true) or redoes one by reversing a Reversal (false), by
 * following reversesId back to the Fold. Undefined when the chain leaves the loaded page.
 */
function undoesFold(entry: CardMoveEntry, find: (id: string) => CardMoveEntry | undefined): boolean | undefined {
  let undoes = true;
  let at: CardMoveEntry | undefined = entry;
  for (let hops = 0; at && at.kind === "reversal" && hops < 1000; hops++) {
    at = at.reversesId === null ? undefined : find(at.reversesId);
    if (at?.kind === "fold") return undoes;
    undoes = !undoes;
  }
  return undefined;
}

/**
 * A card move as lines of text: one, except Everyone Shows, which is one line per Player.
 * A Reversal says what it undid from `undoesFold`, or failing that by following reversesId
 * through `find`, which looks up another card move on the page.
 */
export function cardMoveLines(
  entry: CardMoveEntry,
  names: ActivityNames,
  find: (id: string) => CardMoveEntry | undefined = () => undefined,
): string[] {
  const who = playerName(entry.playerId, names);
  switch (entry.kind) {
    case "deal": {
      const to = entry.dealtTo ?? [];
      const each = entry.perPlayer ?? (to.length > 0 ? entry.count / to.length : entry.count);
      const whom = to.length === 1 ? playerName(to[0]!, names) : `${to.length} Players`;
      return [`Host dealt ${each} to ${whom}`];
    }
    case "board": {
      const cards = entry.faceUp.flatMap((f) => f.cards);
      const board = entry.board ?? [];
      if (board.length > 0 && cards.length > 0) {
        // The first Deal to an empty Board: the new cards are the whole Board.
        if (board.length === cards.length) return [`Host dealt the Board: ${cardsText(board)}`];
        return [`Host dealt ${cardsText(cards)} · Board: ${cardsText(board)}`];
      }
      return [
        cards.length > 0
          ? `Host dealt ${entry.count} to the Board: ${cardsText(cards)}`
          : `Host dealt ${entry.count} to the Board`,
      ];
    }
    case "fold":
      return [`${who} folded`];
    case "show":
    case "showAll":
      return entry.faceUp.map((f) => `${playerName(f.playerId, names)} showed ${cardsText(f.cards)}`);
    case "shuffle":
      return ["Host shuffled the Deck"];
    case "reversal": {
      const undoes = entry.undoesFold ?? undoesFold(entry, find);
      const whose = who === "You" ? "your" : `${who}'s`;
      if (undoes === false) return [`Host folded ${whose} Hand again`];
      if (undoes === true) return [`Host reversed ${whose} Fold`];
      return [`Host reversed ${whose} cards`];
    }
    case "leave":
      return [`${who} left: ${cardCount(entry.count)} to the Muck`];
    case "removal":
      return [`Host removed ${who}: ${cardCount(entry.count)} to the Muck`];
  }
}

/** Any Activity entry as lines of text (see cardMoveLines). */
export function activityLines(
  entry: FeedEntry,
  names: ActivityNames,
  find?: (id: string) => CardMoveEntry | undefined,
): string[] {
  return entry.type === "transfer" ? [activityText(entry, names)] : cardMoveLines(entry, names, find);
}

/** A lookup over a page of the feed for cardMoveLines' `find`. */
export function cardMoveFinder(
  page: ReadonlyArray<FeedEntry & { _id: string }>,
): (id: string) => CardMoveEntry | undefined {
  const byId = new Map<string, CardMoveEntry>();
  for (const e of page) if (e.type === "cards") byId.set(e._id, e);
  return (id) => byId.get(id);
}
