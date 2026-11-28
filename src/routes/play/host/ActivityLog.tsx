import { useMutation, useQuery } from "convex/react";
import { useId } from "react";
import { api } from "../../../../convex/_generated/api";
import { activityLines, cardMoveFinder } from "../../../lib/activityText.ts";
import { getDeviceId } from "../../../lib/device.ts";
import { activityNote, activityNumbers, cardReverseCheck, reverseCheck } from "../../../lib/hostTray.ts";
import type { RoomView } from "../../room/types.ts";
import { useModal } from "./useModal.ts";
import { useRun } from "./useRun.ts";

/** api.activity.feed's most; enough for one sitting in v1. */
const LOG_LIMIT = 200;

/**
 * The Host's full Activity, newest first and numbered, with Reverse on each entry
 * (docs/PRD.md › Host powers): any Transfer, and a Fold until the next Shuffle. A Reversal is a
 * new entry, so it can be reversed in turn.
 */
export function ActivityLog({ view, onClose }: { view: RoomView; onClose: () => void }) {
  const ref = useModal();
  const titleId = useId();
  const entries = useQuery(api.activity.feed, { deviceId: getDeviceId(), roomId: view.room._id, limit: LOG_LIMIT });
  const reverseTransfer = useMutation(api.chips.reverse);
  const reverseCards = useMutation(api.cards.reverse);
  const { busy, error, run } = useRun();
  // Names, not "You": it reads as a record of the table.
  const names = {
    players: new Map(view.players.map((p) => [p._id as string, p.name])),
    pots: new Map(view.pots.map((p) => [p._id as string, p.name])),
  };
  const numbers = activityNumbers(entries ?? []);
  const find = cardMoveFinder(entries ?? []);

  function doReverse(e: NonNullable<typeof entries>[number]) {
    const at = { deviceId: getDeviceId(), roomId: view.room._id };
    void run(() =>
      e.type === "transfer" ? reverseTransfer({ ...at, transferId: e._id }) : reverseCards({ ...at, moveId: e._id }),
    );
  }

  return (
    <dialog ref={ref} className="log" aria-labelledby={titleId} onClose={onClose}>
      <header className="log__head">
        <h2 id={titleId} className="log__title">
          ACTIVITY
        </h2>
        <button type="button" className="round-btn" aria-label="Close Activity" onClick={onClose}>
          ×
        </button>
      </header>
      <p className="log__hint">Newest first. Reversing adds a new entry, which can itself be reversed.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {entries === undefined ? (
        <p className="log__hint" role="status">
          Loading…
        </p>
      ) : entries.length === 0 ? (
        <p className="log__hint">Nothing has moved yet.</p>
      ) : (
        <ol className="log__list">
          {entries.map((e) => {
            const n = numbers.get(e._id)!;
            // null: a card move that can never be reversed, so it gets no Reverse button.
            const check = e.type === "transfer" ? reverseCheck(e, view) : cardReverseCheck(e, view);
            const reason = check && check.reason !== "Already reversed" ? check.reason : null;
            const note = [activityNote(e, numbers), reason].filter(Boolean).join(" · ");
            const lines = activityLines(e, names, find);
            return (
              <li key={e._id} className="log__row">
                <span className="log__num">#{n}</span>
                <div className="log__body">
                  {lines.map((line, i) => (
                    <span key={i} className="log__text">
                      {line}
                    </span>
                  ))}
                  {note && <span className="log__note">{note}</span>}
                </div>
                {check && (
                  <button
                    type="button"
                    className="log__reverse"
                    disabled={busy || !check.canReverse}
                    aria-label={`Reverse #${n}: ${lines.join(", ")}`}
                    onClick={() => doReverse(e)}
                  >
                    Reverse
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </dialog>
  );
}
