/** App-owned API/context traffic waits for the admitted exclusive measurement.
 * Native NDT7 owns its own selected-route sockets and does not use this wrapper.
 * Release is explicit after cleanup, so a late callback never ends isolation.
 */
let startsAt: number | null = null;
export function setExclusiveNetworkWindow(start: number | null) {
  startsAt = start;
}
export function researchRequestFits(
  now: number,
  deadlineMs = 15000,
  guardMs = 2000,
) {
  return startsAt == null || now + deadlineMs + guardMs <= startsAt;
}
