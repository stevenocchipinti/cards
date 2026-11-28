// The table as one Player sees it, as plain text for a terminal or an agent. Pure, so it's tested.

import { cardLabel } from "../../convex/lib/deck.ts";
import { activityLines, type FeedEntry } from "../../src/lib/activityText.ts";

export type LookPlayer = { _id: string; name: string; chips: number; status: string };
export type LookInput = {
  room: {
    code: string;
    stage: string;
    seatingOrder: string[];
    hostPlayerId: string | null;
    cardsEnabled: boolean;
    chipsEnabled: boolean;
  };
  me: { _id: string; name: string };
  players: LookPlayer[];
  pots: { _id: string; name: string; chips: number; contributions: Record<string, number> }[];
  table: {
    deckCount: number;
    muckCount: number;
    board: string[];
    hands: { playerId: string; count: number; cards: (string | null)[] }[];
    myHand: { card: string; faceUp: boolean }[];
    folded: boolean;
  } | null;
  activity: (FeedEntry & { seq?: number | null })[];
  /** Ids of Players online, when known. */
  online?: Set<string>;
};

const cards = (codes: string[]) => codes.map(cardLabel).join(" ");

export function renderLook(v: LookInput): string {
  const { room } = v;
  const name = new Map(v.players.map((p) => [p._id as string, p.name]));
  const lines: string[] = [];
  const features = [room.cardsEnabled && "Cards", room.chipsEnabled && "Chips"].filter(Boolean).join(" + ");
  lines.push(`Room ${room.code} · ${stageText(room.stage)} · ${features} · seen by ${v.me.name}`);

  lines.push("Seating (clockwise):");
  for (const id of room.seatingOrder) {
    const p = v.players.find((x) => x._id === id);
    if (!p || p.status !== "active") continue;
    const bits = [];
    if (room.chipsEnabled) bits.push(`${p.chips} chips`);
    const hand = v.table?.hands.find((h) => h.playerId === id);
    if (hand) {
      const shown = hand.cards.filter((c): c is string => c !== null);
      bits.push(shown.length === hand.count ? `shows ${cards(shown)}` : `${hand.count} cards`);
    }
    const tags = [id === room.hostPlayerId && "Host", id === v.me._id && "you", v.online && !v.online.has(id) && "Away"].filter(Boolean);
    lines.push(`  ${p.name}${tags.length ? ` (${tags.join(", ")})` : ""}${bits.length ? ": " + bits.join(", ") : ""}`);
  }

  if (v.table) {
    const t = v.table;
    lines.push(`Board: ${t.board.length ? cards(t.board) : "empty"} · Deck ${t.deckCount} · Muck ${t.muckCount}`);
    const mine = t.myHand.map((c) => c.card);
    const hint = t.folded ? "folded" : mine.length === 0 ? "no cards" : cards(mine) + (t.myHand.every((c) => c.faceUp) ? " (shown)" : "");
    lines.push(`Your Hand: ${hint}`);
  }

  if (room.chipsEnabled && v.pots.length) {
    const pots = v.pots.map((pot) => {
      const parts = Object.entries(pot.contributions)
        .filter(([, n]) => n > 0)
        .map(([id, n]) => `${name.get(id) ?? "?"} ${n}`);
      return `${pot.name} ${pot.chips}${parts.length ? ` (${parts.join(", ")})` : ""}`;
    });
    lines.push(`Pots: ${pots.join(" · ")}`);
  }

  if (v.activity.length) {
    lines.push("Activity (newest first):");
    const names = { players: name, pots: new Map(v.pots.map((p) => [p._id as string, p.name])) };
    for (const e of v.activity) {
      for (const line of activityLines(e, names)) lines.push(`  ${e.seq != null ? `#${e.seq} ` : ""}${line}`);
    }
  }
  return lines.join("\n");
}

function stageText(stage: string) {
  return stage === "lobby" ? "Lobby" : stage === "inPlay" ? "In Play" : stage === "ended" ? "Ended" : stage;
}
