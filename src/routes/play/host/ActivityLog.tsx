import { useMutation, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId, useRef, useState } from "react";
import { api } from "../../../../convex/_generated/api";
import { feedSegments, nextBoundary } from "../../../lib/activityPages.ts";
import { activityLines, cardMoveFinder } from "../../../lib/activityText.ts";
import { getDeviceId } from "../../../lib/device.ts";
import { activityNote, cardReverseCheck, reverseCheck } from "../../../lib/hostTray.ts";
import type { RoomView } from "../../room/types.ts";
import { useModal } from "./useModal.ts";
import { useRun } from "./useRun.ts";

type Feed = FunctionReturnType<typeof api.activity.feed>;

/**
 * The whole Activity as far as it's been paged back (lib/activityPages.ts), newest first, plus
 * `loadOlder` when there's more. While a segment's query changes (its boundary moved), it keeps
 * showing what it last had, so the list doesn't flash.
 */
function useActivityPages(roomId: RoomView["room"]["_id"]) {
  const [boundaries, setBoundaries] = useState<number[]>([]);
  const segments = feedSegments(boundaries);
  const deviceId = getDeviceId();
  const results = useQueries(
    Object.fromEntries(
      segments.map((args, i) => [String(i), { query: api.activity.feed, args: { deviceId, roomId, ...args } }]),
    ),
  );
  const last = useRef<Record<string, Feed>>({});
  const pages = segments.map((_, i) => {
    const r: unknown = results[String(i)];
    if (r instanceof Error) throw r;
    if (r !== undefined) last.current[String(i)] = r as Feed;
    return last.current[String(i)];
  });
  if (pages[0] === undefined) return { entries: undefined, loadOlder: null };
  const entries = pages.flatMap((p) => p ?? []);
  const tail = pages[pages.length - 1];
  const boundary = tail === undefined ? null : nextBoundary(tail, segments[segments.length - 1]!.limit);
  const loadOlder = boundary === null ? null : () => setBoundaries((b) => (b.includes(boundary) ? b : [...b, boundary]));
  return { entries, loadOlder, loadingOlder: tail === undefined };
}

/**
 * The Host's full Activity, newest first and numbered, with Reverse on each entry
 * (docs/PRD.md › Host powers): any Transfer, and a Fold until the next Shuffle. A Reversal is a
 * new entry, so it can be reversed in turn. Older entries load a page at a time.
 */
export function ActivityLog({ view, onClose }: { view: RoomView; onClose: () => void }) {
  const ref = useModal();
  const titleId = useId();
  const { entries, loadOlder, loadingOlder } = useActivityPages(view.room._id);
  const reverseTransfer = useMutation(api.chips.reverse);
  const reverseCards = useMutation(api.cards.reverse);
  const { busy, error, run } = useRun();
  // Names, not "You": it reads as a record of the table.
  const names = {
    players: new Map(view.players.map((p) => [p._id as string, p.name])),
    pots: new Map(view.pots.map((p) => [p._id as string, p.name])),
  };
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
            const n = e.seq === null ? "" : `#${e.seq}`;
            // null: a card move that can never be reversed, so it gets no Reverse button.
            const check = e.type === "transfer" ? reverseCheck(e, view) : cardReverseCheck(e, view);
            const reason = check && check.reason !== "Already reversed" ? check.reason : null;
            const note = [activityNote(e), reason].filter(Boolean).join(" · ");
            const lines = activityLines(e, names, find);
            return (
              <li key={e._id} className="log__row">
                <span className="log__num">{n}</span>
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
                    aria-label={`Reverse ${n ? `${n}: ` : ""}${lines.join(", ")}`}
                    onClick={() => doReverse(e)}
                  >
                    Reverse
                  </button>
                )}
              </li>
            );
          })}
          {(loadOlder || loadingOlder) && (
            <li className="log__more">
              <button type="button" className="log__reverse" disabled={!loadOlder} onClick={() => loadOlder?.()}>
                {loadingOlder ? "Loading…" : "Load older"}
              </button>
            </li>
          )}
        </ol>
      )}
    </dialog>
  );
}
