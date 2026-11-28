import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { cardLabel } from "../../../convex/lib/deck.ts";
import {
  cardFace,
  fanLayout,
  handControls,
  RAIL_FAN,
  SEAT_FAN,
  SEAT_SHOWN_FAN,
  SHOW_CONFIRM_MS,
  type MyCard,
} from "../../lib/hand.ts";

type Size = "s" | "m";

/** One playing card: its face, or its back when `code` is null. */
export function PlayingCard({ code, size }: { code: string | null; size: Size }) {
  if (code === null) return <span className={`card card--${size} card--back`} aria-hidden="true" />;
  const f = cardFace(code);
  return (
    <span className={`card card--${size}${f.red ? " card--red" : ""}`} role="img" aria-label={f.label}>
      <span aria-hidden="true">{f.rank}</span>
      {f.suit && (
        <span className="card__suit" aria-hidden="true">
          {f.suit}
        </span>
      )}
    </span>
  );
}

/** The Board: face-up cards in the middle of the felt. An empty Board takes no space. */
export function Board({ cards }: { cards: readonly string[] }) {
  if (cards.length === 0) return null;
  return (
    <ul className="board" aria-label={`Board: ${cards.map(cardLabel).join(" ")}`}>
      {cards.map((c, i) => (
        <li key={i}>
          <PlayingCard code={c} size="m" />
        </li>
      ))}
    </ul>
  );
}

/**
 * The small cards in front of a ring avatar's lower edge: backs while the Player holds them,
 * faces once they've Shown. A Player with no cards gets nothing.
 */
export function SeatCards({ cards }: { cards: readonly (string | null)[] }) {
  if (cards.length === 0) return null;
  const shown = cards.every((c) => c !== null);
  const fan = fanLayout(cards.length, shown ? SEAT_SHOWN_FAN : SEAT_FAN);
  return (
    <span className="seat-cards" style={{ width: fan.width }} aria-hidden="true">
      {cards.map((c, i) => (
        <span key={i} className="seat-cards__card" style={fanStyle(fan.cards[i]!)}>
          <PlayingCard code={c} size="s" />
        </span>
      ))}
    </span>
  );
}

function fanStyle({ x, rotate }: { x: number; rotate: number }): CSSProperties {
  return { left: x, rotate: `${rotate}deg` };
}

type HandProps = {
  hand: readonly MyCard[];
  /** Whether I Folded since my Hand was last dealt, for the hint. */
  folded: boolean;
  onFold: () => Promise<void>;
  onShow: () => Promise<void>;
};

/**
 * My Hand, the top row of my rail: fanned face down. Press and hold (or hold Space or Enter)
 * to peek, and let go to turn them back. Shown cards stay face up. Fold acts on the first
 * tap; Show needs a second tap within SHOW_CONFIRM_MS, because it can't be undone.
 */
export function HandRow({ hand, folded, onFold, onShow }: HandProps) {
  const [peek, setPeek] = useState(false);
  const [showArmed, setShowArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const disarm = useRef<ReturnType<typeof setTimeout>>(undefined);
  const controls = handControls({ hand, folded, showArmed, busy });
  const peeking = peek && controls.canPeek;
  const fan = fanLayout(hand.length, RAIL_FAN);

  useEffect(() => () => clearTimeout(disarm.current), []);
  // Let go of the peek if the page is hidden mid-press (a call comes in, the app switches).
  useEffect(() => {
    const stop = () => setPeek(false);
    document.addEventListener("visibilitychange", stop);
    return () => document.removeEventListener("visibilitychange", stop);
  }, []);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  function tapShow() {
    clearTimeout(disarm.current);
    if (!showArmed) {
      setShowArmed(true);
      disarm.current = setTimeout(() => setShowArmed(false), SHOW_CONFIRM_MS);
      return;
    }
    setShowArmed(false);
    void act(onShow);
  }

  function down(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPeek(true);
  }
  function key(e: KeyboardEvent<HTMLButtonElement>, on: boolean) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    setPeek(on);
  }

  const shownCount = hand.filter((c) => c.faceUp).length;
  const handLabel =
    hand.length === 0
      ? "No cards"
      : `Your Hand, ${hand.length} card${hand.length === 1 ? "" : "s"}` +
        (shownCount === hand.length
          ? `, shown: ${hand.map((c) => cardLabel(c.card)).join(" ")}`
          : peeking
            ? `: ${hand.map((c) => cardLabel(c.card)).join(" ")}`
            : ". Press and hold, or hold Space, to peek");

  return (
    <div className="hand-row">
      {hand.length > 0 ? (
        <button
          type="button"
          className={`hand${peeking ? " hand--peek" : ""}`}
          style={{ width: fan.width + 8 }}
          aria-label={handLabel}
          onPointerDown={down}
          onPointerUp={() => setPeek(false)}
          onPointerCancel={() => setPeek(false)}
          onLostPointerCapture={() => setPeek(false)}
          onKeyDown={(e) => key(e, true)}
          onKeyUp={(e) => key(e, false)}
          onBlur={() => setPeek(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {hand.map((c, i) => {
            const up = c.faceUp || peeking;
            return (
              // The button's label names the cards when they're up, so the faces are hidden here.
              <span
                key={i}
                className={`hand__card${up ? " hand__card--up" : ""}`}
                style={fanStyle(fan.cards[i]!)}
                aria-hidden="true"
              >
                <PlayingCard code={c.card} size="m" />
                <PlayingCard code={null} size="m" />
              </span>
            );
          })}
        </button>
      ) : (
        <span className="hand hand--empty" aria-hidden="true" />
      )}
      <span className="hand-row__hint" aria-live="polite">
        {controls.hint}
      </span>
      <button
        type="button"
        className="hand-btn hand-btn--fold"
        disabled={controls.fold.disabled}
        onClick={() => void act(onFold)}
      >
        {controls.fold.label}
      </button>
      <button
        type="button"
        className={`hand-btn hand-btn--show${controls.show.label === "Show?" ? " hand-btn--armed" : ""}`}
        disabled={controls.show.disabled}
        aria-label={controls.show.label === "Show?" ? "Tap again to Show your Hand to everyone" : undefined}
        onClick={tapShow}
      >
        {controls.show.label}
      </button>
    </div>
  );
}
