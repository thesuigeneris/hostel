import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

/** Clears a screen's action results when the person leaves it, so a result never shows beside a later action. */
export function useClearOnLeave(...clear: Array<(value: null) => void>) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: state setters keep their identity for the screen's life
  useFocusEffect(useCallback(() => () => { for (const c of clear) c(null); }, []));
}
