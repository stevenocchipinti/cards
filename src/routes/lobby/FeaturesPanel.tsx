import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { getDeviceId } from "../../lib/device.ts";
import { errorMessage } from "../../lib/errors.ts";
import { resolveFeatures, toggleCheck, toggled, type Feature } from "../../lib/features.ts";
import type { RoomView } from "../room/types.ts";

const FEATURES: { feature: Feature; label: string; hint: string }[] = [
  { feature: "cards", label: "Cards", hint: "A shared Deck, dealt to everyone's phone" },
  { feature: "chips", label: "Chips", hint: "Starting Chips, Pots and the Bank" },
];

/**
 * What the Room uses: Cards, Chips or both, and whether the Deck has 2 Jokers. The Host
 * flips them; everyone else sees the same settings, read-only.
 */
export function FeaturesPanel({ view }: { view: RoomView }) {
  const deviceId = getDeviceId();
  const roomId = view.room._id;
  const headingId = useId();
  const [error, setError] = useState<string | null>(null);
  const features = resolveFeatures(view.room);
  const setFeatures = useMutation(api.rooms.setFeatures).withOptimisticUpdate((store, args) => {
    const current = store.getQuery(api.rooms.getRoom, { deviceId, roomId });
    if (!current) return;
    const { cardsEnabled, chipsEnabled, jokers } = args;
    store.setQuery(
      api.rooms.getRoom,
      { deviceId, roomId },
      {
        ...current,
        room: {
          ...current.room,
          ...(cardsEnabled !== undefined && { cardsEnabled }),
          ...(chipsEnabled !== undefined && { chipsEnabled }),
          ...(jokers !== undefined && { jokers }),
        },
      },
    );
  });

  function change(args: { cardsEnabled?: boolean; chipsEnabled?: boolean; jokers?: boolean }) {
    setError(null);
    setFeatures({ deviceId, roomId, ...args }).catch((err) => setError(errorMessage(err)));
  }

  const host = view.isHost;
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Play with</h2>
      <div className="toggles">
        {FEATURES.map(({ feature, label, hint }) => {
          const check = toggleCheck(features, feature);
          return (
            <Toggle
              key={feature}
              label={label}
              hint={host && !check.canToggle ? check.reason : hint}
              on={features[feature]}
              onToggle={host ? () => change(toggled(features, feature)) : undefined}
              disabled={!check.canToggle}
            />
          );
        })}
        {features.cards && (
          <Toggle
            label="Add 2 Jokers"
            hint={features.jokers ? "54 cards in the Deck" : "52 cards in the Deck"}
            on={features.jokers}
            onToggle={host ? () => change({ jokers: !features.jokers }) : undefined}
          />
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

type ToggleProps = {
  label: string;
  hint: string;
  on: boolean;
  /** The Host's handler. Without it the setting is shown read-only. */
  onToggle?: () => void;
  disabled?: boolean;
};

function Toggle({ label, hint, on, onToggle, disabled }: ToggleProps) {
  const body = (
    <>
      <span className="toggle__text">
        <span className="toggle__label">{label}</span>
        <span className="toggle__hint">{hint}</span>
      </span>
      <span className="toggle__state" aria-hidden={onToggle ? true : undefined}>
        {on ? "On" : "Off"}
      </span>
    </>
  );
  const className = `toggle${on ? " toggle--on" : ""}`;
  if (!onToggle) return <div className={`${className} toggle--static`}>{body}</div>;
  return (
    <button type="button" className={className} aria-pressed={on} disabled={disabled} onClick={onToggle}>
      {body}
    </button>
  );
}
