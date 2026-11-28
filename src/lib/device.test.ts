import { afterEach, expect, test, vi } from "vitest";

// getDeviceId caches per module, so each test loads a fresh copy with its own fake browser.
function fakeBrowser(search: string) {
  const store = (init: Record<string, string> = {}) => {
    const m = new Map(Object.entries(init));
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  const local = store({ "cards.deviceId": "real-device-id" });
  const session = store();
  vi.stubGlobal("window", { location: { search } });
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("sessionStorage", session);
  return { local, session };
}

async function freshDeviceId() {
  vi.resetModules();
  return (await import("./device.ts")).getDeviceId();
}

afterEach(() => vi.unstubAllGlobals());

test("without ?device= it's the real id from localStorage", async () => {
  fakeBrowser("");
  expect(await freshDeviceId()).toBe("real-device-id");
});

test("in dev, ?device= picks the device and keeps it for this tab only", async () => {
  const { local, session } = fakeBrowser("?device=table-bob");
  expect(await freshDeviceId()).toBe("table-bob");
  expect(session.m.get("cards.devDeviceId")).toBe("table-bob");
  expect(local.m.get("cards.deviceId")).toBe("real-device-id");
});

test("production builds ignore ?device=", async () => {
  fakeBrowser("?device=table-bob");
  vi.stubEnv("DEV", false);
  try {
    expect(await freshDeviceId()).toBe("real-device-id");
  } finally {
    vi.unstubAllEnvs();
  }
});
