import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { activityLines, cardMoveFinder } from "../../lib/activityText.ts";
import { getDeviceId } from "../../lib/device.ts";
import type { RoomView } from "../room/types.ts";

/** How many lines show under the Pots. */
const LINES = 2;

/**
 * The last two lines of Activity, newest first, under the Pots. An entry can be more than one
 * line (Everyone Shows is one per Player), so it reads a few entries and keeps the first two lines.
 */
export function ActivityTicker({ view }: { view: RoomView }) {
  const entries = useQuery(api.activity.feed, { deviceId: getDeviceId(), roomId: view.room._id, limit: 5 });
  const names = {
    players: new Map(view.players.map((p) => [p._id as string, p.name])),
    pots: new Map(view.pots.map((p) => [p._id as string, p.name])),
    meId: view.me._id,
  };
  const find = cardMoveFinder(entries ?? []);
  const lines = (entries ?? [])
    .flatMap((e) => activityLines(e, names, find).map((text, i) => ({ key: `${e._id}:${i}`, text })))
    .slice(0, LINES);
  return (
    <ol className="ticker" aria-label="Latest Activity" aria-live="polite">
      {lines.map((l) => (
        <li key={l.key}>{l.text}</li>
      ))}
    </ol>
  );
}
