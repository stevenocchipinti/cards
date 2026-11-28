// Pure command-line parsing for the table CLI, kept apart so it can be tested.

export type Parsed = {
  positionals: string[];
  flags: Record<string, string | true>;
};

/** Flags that take a value (`--deal 2` or `--deal=2`). Every other flag is a switch. */
const VALUE_FLAGS = new Set(["players", "names", "starting", "deal", "board", "room", "url", "site", "every"]);

export function parseArgs(argv: string[]): Parsed {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const name = arg.slice(2, eq === -1 ? undefined : eq);
    if (eq !== -1) {
      flags[name] = arg.slice(eq + 1);
    } else if (VALUE_FLAGS.has(name)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`--${name} needs a value`);
      flags[name] = value;
      i++;
    } else {
      flags[name] = true;
    }
  }
  return { positionals, flags };
}

/** A flag as a whole number, or the fallback when it's absent. */
export function intFlag(flags: Parsed["flags"], name: string, fallback: number): number {
  const raw = flags[name];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (raw === true || !Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
  return n;
}

/** A positional as a positive whole number, for amounts and card counts. */
export function positiveInt(raw: string | undefined, what: string): number {
  const n = Number(raw);
  if (raw === undefined || !Number.isInteger(n) || n <= 0) throw new Error(`${what} must be a positive whole number`);
  return n;
}

/** Names for the fake Players besides the Host: `--names` wins, else `--players` (others) from a stock list. */
export function otherNames(flags: Parsed["flags"]): string[] {
  if (typeof flags.names === "string") {
    return flags.names
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
  }
  const count = intFlag(flags, "players", 3);
  return Array.from({ length: count }, (_, i) => STOCK_NAMES[i] ?? `Player ${i + 2}`);
}

export const STOCK_NAMES = [
  "Alice",
  "Bob",
  "Chen",
  "Dana",
  "Eli",
  "Fran",
  "Gus",
  "Hana",
  "Ivo",
  "Jo",
  "Kai",
  "Lea",
];

/** Case-insensitive match of a typed name against a list, preferring an exact match over a prefix. */
export function matchName<T extends { name: string }>(items: T[], typed: string): T {
  const want = typed.toLowerCase();
  const exact = items.filter((i) => i.name.toLowerCase() === want);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) throw new Error(`More than one "${typed}"`);
  const prefix = items.filter((i) => i.name.toLowerCase().startsWith(want));
  if (prefix.length === 1) return prefix[0]!;
  if (prefix.length > 1) throw new Error(`"${typed}" could be ${prefix.map((i) => i.name).join(" or ")}`);
  throw new Error(`No one called "${typed}" (have: ${items.map((i) => i.name).join(", ") || "nobody"})`);
}
