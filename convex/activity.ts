import { v } from "convex/values";
import { query } from "./_generated/server";
import { cardMoveEntries, cardMoveEntry } from "./cards";
import { activityLimit, transferEntries, transferEntry } from "./chips";
import { findPlayer } from "./lib/auth";

// Activity (GLOSSARY.md): every Transfer and card move in the Room, in one feed.

/**
 * The whole Activity, newest first: Transfers ({ type: "transfer", ... }, the same fields as
 * api.chips.activity) and card moves ({ type: "cards", ... }). Cards nobody else can see are
 * never named. Empty for anyone not in the Room.
 */
export const feed = query({
  args: { deviceId: v.string(), roomId: v.id("rooms"), limit: v.optional(v.number()) },
  returns: v.array(v.union(transferEntry.extend({ type: v.literal("transfer") }), cardMoveEntry)),
  handler: async (ctx, args) => {
    const found = await findPlayer(ctx, args.roomId, args.deviceId);
    if (!found) return [];
    const limit = activityLimit(args.limit);
    const transfers = await ctx.db
      .query("transfers")
      .withIndex("by_roomId", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(limit);
    const moves = await ctx.db
      .query("cardMoves")
      .withIndex("by_roomId", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(limit);
    const entries = [
      ...transferEntries(transfers).map((e) => ({ type: "transfer" as const, ...e })),
      ...(await cardMoveEntries(ctx, found.room, moves)),
    ];
    return entries.sort((a, b) => b._creationTime - a._creationTime).slice(0, limit);
  },
});
