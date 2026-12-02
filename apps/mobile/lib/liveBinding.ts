/** Holds the value bound most recently; a binding can be released only by the holder that made it. */
export function liveBinding<T>() {
  let live: T | null = null;
  return {
    current: () => live,
    bind(value: T) {
      live = value;
      return () => {
        if (live === value) live = null;
      };
    },
  };
}
