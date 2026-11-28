import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Avatar } from "../../../components/Avatar.tsx";
import {
  anyFaceDown,
  canDealToBoard,
  cardCounts,
  dealButton,
  dealTo,
  dealtMessage,
  MAX_DEAL,
  stepCount,
} from "../../../lib/dealTray.ts";
import { getDeviceId } from "../../../lib/device.ts";
import { isAway, seatedPlayers, type RoomView } from "../../room/types.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { useRun } from "./useRun.ts";

type Props = {
  view: RoomView;
  online: Set<string> | undefined;
};

/**
 * The Host tray's Cards section (docs/PRD.md › Milestone 2: Cards): Deal, Deal to Board,
 * Everyone Shows and Shuffle. It's used every hand, so Deal works right here, with no panel.
 */
export function CardsSection({ view, online }: Props) {
  const roomArgs = { deviceId: getDeviceId(), roomId: view.room._id };
  const table = useQuery(api.cards.table, roomArgs);
  const deal = useMutation(api.cards.deal);
  const dealToBoard = useMutation(api.cards.dealToBoard);
  const showAll = useMutation(api.cards.showAll);
  const shuffle = useMutation(api.cards.shuffle);
  const [count, setCount] = useState(2);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const run = useRun();
  const shuffleRun = useRun();

  // Loading, or Cards is off: nothing to show.
  if (!table) return null;

  const seated = seatedPlayers(view);
  const chosen = dealTo(
    seated.map((p) => p._id),
    unticked,
  ) as Id<"players">[];
  const button = dealButton(count, chosen.length, table.deckCount);

  async function act(action: () => Promise<unknown>, message: string) {
    setDone(null);
    if (await run.run(action)) setDone(message);
  }

  function toggle(id: string) {
    setDone(null);
    run.setError(null);
    setUnticked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function step(by: number) {
    setDone(null);
    run.setError(null);
    setCount((c) => stepCount(c, by));
  }

  return (
    <section className="tray__section" aria-labelledby="tray-cards">
      <h3 id="tray-cards" className="tray__sec">
        Cards <small>{cardCounts(table)}</small>
      </h3>
      {done && (
        <p className="tray__done" role="status">
          {done}
        </p>
      )}
      {run.error && (
        <p className="error" role="alert">
          {run.error}
        </p>
      )}
      <div className="tray__box">
        <div className="tray__box-top">
          <b id="tray-deal">Deal</b>
          <span className="stepper">
            <button
              type="button"
              className="round-btn"
              aria-label="One fewer card"
              disabled={count <= 1}
              onClick={() => step(-1)}
            >
              −
            </button>
            <output aria-label="Cards each" aria-live="polite">
              {count}
            </output>
            <button
              type="button"
              className="round-btn"
              aria-label="One more card"
              disabled={count >= MAX_DEAL}
              onClick={() => step(1)}
            >
              +
            </button>
          </span>
        </div>
        <div className="ticks" role="group" aria-labelledby="tray-deal">
          {seated.map((p) => {
            const away = isAway(online, view, p._id);
            const on = !unticked.has(p._id);
            return (
              <button
                key={p._id}
                type="button"
                className="tick"
                aria-pressed={on}
                aria-label={`${p.name}${away ? ", Away" : ""}`}
                onClick={() => toggle(p._id)}
              >
                <span className="tick__box" aria-hidden="true">
                  {on ? "✓" : ""}
                </span>
                <Avatar name={p.name} color={p.color} size={24} away={away} />
                {p.name}
                {away && <em>Away</em>}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="tray-btn tray-btn--gold"
          disabled={button.disabled || run.busy}
          onClick={() =>
            void act(() => deal({ ...roomArgs, playerIds: chosen, count }), dealtMessage(count, chosen.length))
          }
        >
          {button.label}
        </button>
        <p className="tray__hint">
          {button.reason ?? "One at a time around the Seating Order, added to what they hold."}
        </p>
      </div>
      <div className="tray__box">
        <div className="tray__box-top">
          <b>Deal to Board</b>
        </div>
        <div className="tray__grid">
          {[1, 3].map((n) => (
            <button
              key={n}
              type="button"
              className="tray-btn"
              disabled={!canDealToBoard(n, table.deckCount) || run.busy}
              onClick={() =>
                void act(() => dealToBoard({ ...roomArgs, count: n }), `Dealt ${n} to the Board.`)
              }
            >
              {n === 1 ? "1 card" : `${n} cards`}
            </button>
          ))}
        </div>
      </div>
      <div className="tray__grid">
        <button
          type="button"
          className="tray-btn tray-btn--mint"
          disabled={!anyFaceDown(table) || run.busy}
          onClick={() => void act(() => showAll(roomArgs), "Every Hand that hasn't Folded is face up.")}
        >
          Everyone Shows
        </button>
        <button
          type="button"
          className="tray-btn tray-btn--danger"
          disabled={run.busy}
          onClick={() => {
            setDone(null);
            run.setError(null);
            setConfirming(true);
          }}
        >
          Shuffle…
        </button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Shuffle the Deck?"
          confirmLabel="Shuffle"
          busy={shuffleRun.busy}
          error={shuffleRun.error}
          onConfirm={() =>
            void shuffleRun.run(() => shuffle(roomArgs)).then((ok) => {
              if (!ok) return;
              setConfirming(false);
              setDone("Shuffled. Every card is back in the Deck.");
            })
          }
          onCancel={() => {
            shuffleRun.setError(null);
            setConfirming(false);
          }}
        >
          <p>
            Every card in the Hands, on the Board and in the Muck goes back into the Deck in a new order. This ends the
            hand, and Folds can't be reversed after it.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
