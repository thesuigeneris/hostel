/** Remembers the screen on show for the life of the JavaScript runtime, which outlives an activity that Android recreates. */
export function locationMemory() {
  let last: string | null = null;
  return {
    remember(path: string) {
      last = path;
    },
    /** The screen to return to when a new navigation tree opens, or null on a cold start or on the same screen. */
    restoreTarget(current: string) {
      return last !== null && last !== current ? last : null;
    },
  };
}
