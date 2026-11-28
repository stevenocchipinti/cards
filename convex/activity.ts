import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, query, type QueryCtx } from "./_generated/server";
import { cardMoveEntries, cardMoveEntry } from "./cards";
import { activityLimit, transferEntries, transferEntry } from "./chips";
import { findPlayer } from "./lib/auth";

// Activity (GLOSSARY.md): every Transfer and card move in the Room, in one feed, numbered by
// one per-Room sequence (lib/activitySeq.ts).

type Bounds = { before?: number; from?: number };

/** The newest `limit` Transfers within the bounds. */
async function transferRows(ctx: QueryCtx, roomId: Id<"rooms">, { before, from }: Bounds, limit: number) {
  return await ctx.db
    .query("transfers")
    .withIndex("by_roomId_and_seq", (q) => {
      const room = q.eq("roomId", roomId);
      if (from !== undefined && before !== undefined) return room.gte("seq", from).lt("seq", before);
      if (from !== undefined) return room.gte("seq", from);
      if (before !== undefined) return room.lt("seq", before);
      return room;
    })
    .order("desc")
    .take(limit);
}

/** The newest `limit` card moves within the bounds. */
async function cardMoveRows(ctx: QueryCtx, roomId: Id<"rooms">, { before, from }: Bounds, limit: number) {
  return await ctx.db
    .query("cardMoves")
    .withIndex("by_roomId_and_seq", (q) => {
      const room = q.eq("roomId", roomId);
      if (from !== undefined && before !== undefined) return room.gte("seq", from).lt("seq", before);
      if (from !== undefined) return room.gte("seq", from);
      if (before !== undefined) return room.lt("seq", before);
      return room;
    })
    .order("desc")
    .take(limit);
}

/**
 * Activity, newest first: Transfers ({ type: "transfer", ... }) and card moves
 * ({ type: "cards", ... }), each with its number (`seq`). Pages by number: `before` keeps
 * entries numbered below it, `from` those numbered at or above it, and `limit` caps the count.
 * A page shorter than `limit` is the end. Cards nobody else can see are never named. Empty for
 * anyone not in the Room.
 */
export const feed = query({
  args: {
    deviceId: v.string(),
    roomId: v.id("rooms"),
    limit: v.optional(v.number()),
    before: v.optional(v.number()),
    from: v.optional(v.number()),
  },
  returns: v.array(v.union(transferEntry.extend({ type: v.literal("transfer") }), cardMoveEntry)),
  handler: async (ctx, args) => {
    const found = await findPlayer(ctx, args.roomId, args.deviceId);
    if (!found) return [];
    const limit = activityLimit(args.limit);
    const bounds = { before: args.before, from: args.from };
    const newest = args.before === undefined;
    const transfers = await transferRows(ctx, args.roomId, bounds, limit);
    const moves = await cardMoveRows(ctx, args.roomId, bounds, limit);
    const entries = [
      ...(await transferEntries(ctx, transfers, newest)).map((e) => ({ type: "transfer" as const, ...e })),
      ...(await cardMoveEntries(ctx, found.room, moves, newest)),
    ];
    // Unnumbered rows (from before numbering) are the oldest.
    const order = (e: { seq: number | null; _creationTime: number }) => [e.seq ?? -1, e._creationTime] as const;
    return entries
      .sort((a, b) => {
        const [sa, ta] = order(a);
        const [sb, tb] = order(b);
        return sb - sa || tb - ta;
      })
      .slice(0, limit);
  },
});

/** How many Rooms backfillSeq numbers per run before scheduling the next. */
const BACKFILL_ROOMS = 10;

/**
 * One-off: numbers the Activity of Rooms from before `seq` existed, oldest first by creation
 * time, then schedules itself for the next Rooms. Renumbers each Room's whole Activity, so it's
 * safe to run again. Run with `npx convex run activity:backfillSeq`.
 */
export const backfillSeq = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const page = await ctx.db.query("rooms").paginate({ numItems: BACKFILL_ROOMS, cursor: args.cursor ?? null });
    for (const room of page.page) {
      const transfers = await ctx.db
        .query("transfers")
        .withIndex("by_roomId_and_seq", (q) => q.eq("roomId", room._id))
        .collect();
      const moves = await ctx.db
        .query("cardMoves")
        .withIndex("by_roomId_and_seq", (q) => q.eq("roomId", room._id))
        .collect();
      const all = [
        ...transfers.map((doc) => ({ table: "transfers" as const, doc })),
        ...moves.map((doc) => ({ table: "cardMoves" as const, doc })),
      ].sort((a, b) => a.doc._creationTime - b.doc._creationTime);
      for (const [i, { table, doc }] of all.entries()) {
        if (doc.seq === i + 1) continue;
        if (table === "transfers") await ctx.db.patch("transfers", doc._id as Id<"transfers">, { seq: i + 1 });
        else await ctx.db.patch("cardMoves", doc._id as Id<"cardMoves">, { seq: i + 1 });
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.activity.backfillSeq, { cursor: page.continueCursor });
    return null;
  },
});
