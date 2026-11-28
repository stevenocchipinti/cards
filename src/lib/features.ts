// Which of the Room's features are on (docs/PRD.md › Milestone 2: Cards › Turning it on).
// Pure, so it's tested. The server enforces the same rules in api.rooms.setFeatures.

export type FeatureFlags = { cardsEnabled?: boolean; chipsEnabled?: boolean; jokers?: boolean };

export type Features = {
  cards: boolean;
  chips: boolean;
  /** "Add 2 Jokers". Only counts while Cards is on. */
  jokers: boolean;
};

export type Feature = "cards" | "chips";

/** A Room's features. Chips is on unless turned off, so Rooms made before Cards behave as before. */
export function resolveFeatures(flags: FeatureFlags): Features {
  const cards = flags.cardsEnabled === true;
  return { cards, chips: flags.chipsEnabled !== false, jokers: cards && flags.jokers === true };
}

export type ToggleCheck = { canToggle: true; reason: null } | { canToggle: false; reason: string };

/** Whether the Host can flip this feature now: at least one of Cards and Chips must stay on. */
export function toggleCheck(features: Features, feature: Feature): ToggleCheck {
  const other: Feature = feature === "cards" ? "chips" : "cards";
  if (features[feature] && !features[other]) {
    return { canToggle: false, reason: "Cards, Chips or both must be on" };
  }
  return { canToggle: true, reason: null };
}

/** The setFeatures arguments for flipping a feature. */
export function toggled(features: Features, feature: Feature): { cardsEnabled: boolean } | { chipsEnabled: boolean } {
  return feature === "cards" ? { cardsEnabled: !features.cards } : { chipsEnabled: !features.chips };
}

/** A one-line summary for the Lobby, e.g. "Cards (with 2 Jokers) and Chips". */
export function featureSummary(features: Features): string {
  const cards = features.jokers ? "Cards (with 2 Jokers)" : "Cards";
  if (features.cards && features.chips) return `${cards} and Chips`;
  return features.cards ? `${cards} only` : "Chips only";
}
