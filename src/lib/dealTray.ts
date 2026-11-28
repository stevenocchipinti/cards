// The Host tray's Cards section (docs/PRD.md › Milestone 2: Cards). Pure, so it's tested.
// The server enforces every rule too; these decide what the tray offers and why a button is
// disabled, from the counts api.cards.table gives.

/** The most cards a Deal can ask for each: the whole Deck with both Jokers. */
export const MAX_DEAL = 54;

/** The parts of api.cards.table these rules read. */
export type CardTable = {
  deckCount: number;
  muckCount: number;
  board: ReadonlyArray<string>;
  hands: ReadonlyArray<{ cards: ReadonlyArray<string | null> }>;
};

/** The header line: counts only, which give nothing away. */
export function cardCounts(t: CardTable): string {
  return `Deck ${t.deckCount} · Board ${t.board.length} · Muck ${t.muckCount}`;
}

/** The −/+ count of cards each, kept within 1..MAX_DEAL. */
export function stepCount(count: number, step: number): number {
  return Math.max(1, Math.min(MAX_DEAL, count + step));
}

/**
 * Who the Deal goes to, in Seating Order. The tray remembers who the Host *unticked*, so
 * everyone is ticked by default, Away Players included, and so is anyone who joins later.
 */
export function dealTo(seated: ReadonlyArray<string>, unticked: ReadonlySet<string>): string[] {
  return seated.filter((id) => !unticked.has(id));
}

export type DealButton = { label: string; disabled: boolean; reason: string | null };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The Deal button names the result ("Deal 2 to 5 Players") and says why it can't. */
export function dealButton(count: number, players: number, deckCount: number): DealButton {
  if (players === 0) return { label: "Tick someone to deal to", disabled: true, reason: null };
  const label = `Deal ${count} to ${plural(players, "Player")}`;
  const need = count * players;
  if (need > deckCount) {
    const left = deckCount === 0 ? "The Deck is empty." : `Only ${deckCount} left in the Deck.`;
    return { label, disabled: true, reason: `${left} That Deal needs ${need}. Shuffle first, or deal fewer.` };
  }
  return { label, disabled: false, reason: null };
}

/** Deal to Board can't take more than the Deck holds. */
export function canDealToBoard(count: number, deckCount: number): boolean {
  return count <= deckCount;
}

/** Everyone Shows only does something while some Hand is still face down. */
export function anyFaceDown(t: CardTable): boolean {
  return t.hands.some((h) => h.cards.some((c) => c === null));
}

/** What the tray says after a Deal works, e.g. "Dealt 2 to 5 Players." */
export function dealtMessage(count: number, players: number): string {
  return `Dealt ${count} to ${plural(players, "Player")}.`;
}
