/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as activity from "../activity.js";
import type * as bearings from "../bearings.js";
import type * as cards from "../cards.js";
import type * as chips from "../chips.js";
import type * as lib_activitySeq from "../lib/activitySeq.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_deck from "../lib/deck.js";
import type * as presence from "../presence.js";
import type * as rooms from "../rooms.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  bearings: typeof bearings;
  cards: typeof cards;
  chips: typeof chips;
  "lib/activitySeq": typeof lib_activitySeq;
  "lib/auth": typeof lib_auth;
  "lib/deck": typeof lib_deck;
  presence: typeof presence;
  rooms: typeof rooms;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  presence: import("@convex-dev/presence/_generated/component.js").ComponentApi<"presence">;
};
