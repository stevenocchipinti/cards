import { useMutation, useQuery } from "convex/react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { api } from "../../../convex/_generated/api";
import { LeaveDialog } from "../../components/LeaveDialog.tsx";
import { getDeviceId } from "../../lib/device.ts";
import { errorMessage } from "../../lib/errors.ts";
import { resolveFeatures } from "../../lib/features.ts";
import { DESIGN_WIDTH, RING_CENTER_Y, RING_RADIUS } from "../../lib/ringLayout.ts";
import { cappedAmount, sendBarState } from "../../lib/sendBar.ts";
import { isAway, type RoomView } from "../room/types.ts";
import { ActivityTicker } from "./ActivityTicker.tsx";
import { Board, HandRow } from "./Cards.tsx";
import { HostTrayPlaceholder } from "./HostTrayPlaceholder.tsx";
import { Pots } from "./Pots.tsx";
import { Rail } from "./Rail.tsx";
import { Ring, SEAT_BELOW_CENTRE_PX, SEAT_CARDS_EXTRA_PX } from "./Ring.tsx";
import { TopBar } from "./TopBar.tsx";
import { ringPlayers, sameTarget, tapRingLayout, targetName, type RingLayout, type TargetRef } from "./targets.ts";

/** What the dealer tray (#7) gets when the Host opens it. */
export type HostTrayContext = {
  view: RoomView;
  /** Who's connected (presence), to mark Away Players; undefined while loading. */
  online: Set<string> | undefined;
  /** The Target tapped (or aimed at) on the Play screen, e.g. who to Award a Pot to. */
  target: TargetRef | null;
  clearTarget: () => void;
  close: () => void;
};

type Props = {
  view: RoomView;
  online: Set<string> | undefined;
  /** Where the ring's avatars go. Defaults to tap mode; compass mode (#9) passes its own. */
  layout?: RingLayout;
  /** The compass toggle (#9), shown in the top bar. */
  modeSwitch?: ReactNode;
  /** The send bar's hint with no Target; compass mode can say "Aim or tap a Target". */
  noTargetHint?: string;
  /** Compass mode (#9): a long-press on a Player or Pot, to lock its Bearing. */
  onHold?: (t: TargetRef) => void;
  /** Compass mode (#9): drawn over the screen (the aim marker, a toast). */
  overlay?: ReactNode;
  /** Compass mode (#9): a line on the felt under the Activity (a hint or why it fell back). */
  feltNote?: ReactNode;
  /** The dealer tray (#7). Until then, a placeholder. */
  renderHostTray?: (ctx: HostTrayContext) => ReactNode;
};

/**
 * In Play (docs/PRD.md › Play screen): the ring of other Players across the top, the Pots
 * and latest Activity on the felt, and my rail at the bottom. Pick an amount, pick a Target,
 * swipe up.
 */
export function PlayScreen({
  view,
  online,
  layout = tapRingLayout,
  modeSwitch,
  noTargetHint,
  onHold,
  overlay,
  feltNote,
  renderHostTray,
}: Props) {
  const ref = useRef<HTMLElement>(null);
  const width = useWidth(ref);
  const [leaving, setLeaving] = useState(false);
  const [hostOpen, setHostOpen] = useState(false);
  const [amount, setAmount] = useState(0);
  const [selected, setSelected] = useState<TargetRef | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = useMutation(api.chips.send);
  // Each feature's UI only appears when it's on (docs/PRD.md › Milestone 2 › Turning it on).
  const features = resolveFeatures(view.room);
  const cards = useCards(view, features.cards);

  const { slots, aimed } = layout(ringPlayers(view), width);
  // The felt starts below the ring's lowest avatar label, however the layout arranged them.
  const ringBottom = Math.max(
    RING_TOP_PX,
    ...slots.map((s) => s.y + (SEAT_BELOW_CENTRE_PX + (cards.of(s.target._id).length ? SEAT_CARDS_EXTRA_PX : 0)) * s.scale),
  );
  // A tapped Target wins over an aimed one. One that's gone (Left, Removed) no longer counts.
  const tapped = targetName(view, selected) !== null ? selected : null;
  const target = tapped ?? aimed;
  const name = targetName(view, target);
  const myChips = view.me.chips;
  const bar = sendBarState({ targetName: name, amount, myChips, busy, noTargetHint });

  function pick(t: TargetRef) {
    setError(null);
    setSelected(sameTarget(tapped, t) ? null : t);
  }

  async function doSend() {
    const amt = cappedAmount(amount, myChips);
    if (!bar.canSend || !target || busy) return;
    setBusy(true);
    setError(null);
    try {
      await send({ deviceId: getDeviceId(), roomId: view.room._id, to: target, amount: amt });
      navigator.vibrate?.(20);
      setAmount(0);
      setSelected(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const hand = cards.table && (
    <HandRow
      hand={cards.table.myHand}
      folded={cards.folded}
      onFold={() => cards.run("fold", setError)}
      onShow={() => cards.run("show", setError)}
    />
  );

  return (
    <main ref={ref} className="play" style={{ "--ring-bottom": `${Math.round(ringBottom)}px` } as CSSProperties}>
      <TopBar
        code={view.room.code}
        modeSwitch={modeSwitch}
        onHost={view.isHost ? () => setHostOpen(true) : undefined}
        onLeave={() => setLeaving(true)}
      />
      <Ring
        width={width}
        slots={slots}
        isAway={(p) => isAway(online, view, p._id)}
        isTarget={(p) => target?.kind === "player" && target.playerId === p._id}
        onPick={(p) => pick({ kind: "player", playerId: p._id })}
        cardsOf={cards.table ? (p) => cards.of(p._id) : undefined}
        onHold={onHold && ((p) => onHold({ kind: "player", playerId: p._id }))}
        showChips={features.chips}
      />
      <div className="play__felt">
        {cards.table && <Board cards={cards.table.board} />}
        {features.chips && (
          <Pots
            view={view}
            isTarget={(pot) => target?.kind === "pot" && target.potId === pot._id}
            onPick={(pot) => pick({ kind: "pot", potId: pot._id })}
            onHold={onHold && ((pot) => onHold({ kind: "pot", potId: pot._id }))}
          />
        )}
        <ActivityTicker view={view} />
        {feltNote}
      </div>
      {features.chips ? (
        <Rail
          myChips={myChips}
          amount={amount}
          onAmount={(n) => {
            setError(null);
            setAmount(n);
          }}
          targetName={name}
          bar={bar}
          onSend={() => void doSend()}
          error={error}
          hand={hand}
        />
      ) : (
        // Cards only: the rail holds just my Hand.
        hand && (
          <section className="rail" aria-label="Your Hand">
            {hand}
            {error && (
              <p className="rail__error" role="alert">
                {error}
              </p>
            )}
          </section>
        )
      )}
      {overlay}
      <LeaveDialog view={view} open={leaving} onClose={() => setLeaving(false)} />
      {hostOpen &&
        (renderHostTray ?? ((ctx) => <HostTrayPlaceholder onClose={ctx.close} />))({
          view,
          online,
          target,
          clearTarget: () => setSelected(null),
          close: () => setHostOpen(false),
        })}
    </main>
  );
}

/**
 * The Room's cards (api.cards.table) when Cards is on, plus Fold and Show. `folded` is whether
 * I Folded on this device since my Hand was last dealt; the server doesn't say, and it only
 * changes the hint ("Folded" rather than "No cards yet").
 */
function useCards(view: RoomView, on: boolean) {
  const args = { deviceId: getDeviceId(), roomId: view.room._id };
  const table = useQuery(api.cards.table, on ? args : "skip") ?? null;
  const fold = useMutation(api.cards.fold);
  const show = useMutation(api.cards.show);
  const [folded, setFolded] = useState(false);
  const holding = (table?.myHand.length ?? 0) > 0;
  useEffect(() => {
    if (holding) setFolded(false);
  }, [holding]);

  const byPlayer = new Map((table?.hands ?? []).map((h) => [h.playerId as string, h.cards]));
  return {
    table,
    folded: folded && !holding,
    of: (playerId: string): readonly (string | null)[] => byPlayer.get(playerId) ?? [],
    async run(what: "fold" | "show", onError: (msg: string | null) => void) {
      onError(null);
      try {
        await (what === "fold" ? fold : show)(args);
        if (what === "fold") setFolded(true);
        navigator.vibrate?.(20);
      } catch (err) {
        onError(errorMessage(err));
      }
    },
  };
}

/** The top of the arc, where the felt would start with nobody else at the table. */
const RING_TOP_PX = RING_CENTER_Y - RING_RADIUS;

/** The screen's width in px, for the ring geometry (designed at 390, used at 360 to 430). */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(DESIGN_WIDTH);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}
