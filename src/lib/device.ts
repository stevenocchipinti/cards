// A Player is identified by their device, not an account (see GLOSSARY.md › Player).
// This random id is the device's secret; it is sent with every mutation and never shown.

const KEY = "cards.deviceId";
const DEV_KEY = "cards.devDeviceId";

/**
 * Dev builds only: `?device=<id>` makes this tab that device (a fake Player from
 * `npm run table`), kept in sessionStorage so it survives reloads but not other tabs, and never
 * touching the real id in localStorage. Production builds ignore it.
 */
function devOverride(): string | null {
  if (!import.meta.env.DEV) return null;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("device");
    if (fromUrl) sessionStorage.setItem(DEV_KEY, fromUrl);
    return fromUrl ?? sessionStorage.getItem(DEV_KEY);
  } catch {
    return null;
  }
}

let cached: string | null = null;

export function getDeviceId(): string {
  if (cached) return cached;
  const dev = devOverride();
  if (dev) return (cached = dev);
  try {
    const existing = localStorage.getItem(KEY);
    if (existing) return (cached = existing);
  } catch {
    // Storage blocked (private mode etc.): fall through to an in-memory id.
  }
  const fresh = crypto.randomUUID();
  try {
    localStorage.setItem(KEY, fresh);
  } catch {
    // Ignore: this device just won't be recognised after a reload.
  }
  return (cached = fresh);
}
