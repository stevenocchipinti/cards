import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

// Every Activity entry (a Transfer or a card move) gets the next number in its Room, from one
// sequence shared by both tables, so numbers are unique, ordered and never change.
//
// It reads the newest number in each table rather than keeping a counter on the Room, so a
// Transfer doesn't rewrite the Room doc that nearly every query reads. Two entries racing in
// one Room both read the same index tails, so Convex retries one of them, and they can't share
// a number.

/** The number for a new Activity entry in this Room: one more than the newest so far. */
export async function nextActivitySeq(ctx: MutationCtx, roomId: Id<"rooms">): Promise<number> {
  const transfer = await ctx.db
    .query("transfers")
    .withIndex("by_roomId_and_seq", (q) => q.eq("roomId", roomId))
    .order("desc")
    .first();
  const move = await ctx.db
    .query("cardMoves")
    .withIndex("by_roomId_and_seq", (q) => q.eq("roomId", roomId))
    .order("desc")
    .first();
  return Math.max(transfer?.seq ?? 0, move?.seq ?? 0) + 1;
}
