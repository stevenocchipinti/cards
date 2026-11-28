import { expect, test } from "vitest";
import { intFlag, matchName, otherNames, parseArgs, positiveInt } from "./args.ts";

test("positionals, switches and value flags in either form", () => {
  expect(parseArgs(["new", "--deal", "2", "--board=3", "--no-chips", "x"])).toEqual({
    positionals: ["new", "x"],
    flags: { deal: "2", board: "3", "no-chips": true },
  });
});

test("a value flag with nothing after it is an error", () => {
  expect(() => parseArgs(["new", "--deal"])).toThrow("--deal needs a value");
  expect(() => parseArgs(["new", "--deal", "--lobby"])).toThrow("--deal needs a value");
});

test("everything after -- is positional", () => {
  expect(parseArgs(["as", "bob", "--", "--weird"]).positionals).toEqual(["as", "bob", "--weird"]);
});

test("numbers are checked", () => {
  expect(intFlag({ deal: "2" }, "deal", 0)).toBe(2);
  expect(intFlag({}, "deal", 7)).toBe(7);
  expect(() => intFlag({ deal: "two" }, "deal", 0)).toThrow("whole number");
  expect(positiveInt("5", "Amount")).toBe(5);
  expect(() => positiveInt("0", "Amount")).toThrow("positive");
  expect(() => positiveInt(undefined, "Amount")).toThrow("positive");
});

test("other Players come from --names, else --players stock names", () => {
  expect(otherNames({ names: "Ann, Ben,," })).toEqual(["Ann", "Ben"]);
  expect(otherNames({ players: "2" })).toEqual(["Alice", "Bob"]);
  expect(otherNames({})).toHaveLength(3);
});

test("names match case-insensitively, exact before prefix", () => {
  const people = [{ name: "Al" }, { name: "Alice" }, { name: "Bob" }];
  expect(matchName(people, "al")).toBe(people[0]);
  expect(matchName(people, "ali")).toBe(people[1]);
  expect(matchName(people, "B")).toBe(people[2]);
  expect(() => matchName([{ name: "Ann" }, { name: "Andy" }], "an")).toThrow("could be Ann or Andy");
  expect(() => matchName(people, "zed")).toThrow('No one called "zed"');
});
