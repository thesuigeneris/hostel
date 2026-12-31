import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { errorMessage } from './api';

/** Runs `reload` each time the app comes back to the foreground, as it does after a payment in the browser. */
export function useReloadOnReturn(reload: () => unknown) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') latest.current();
    });
    return () => sub.remove();
  }, []);
}

/** Loads data when the screen gains focus, and again on pull-to-refresh or `reload()`; while `wait` is true the load is held. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = [], wait = false) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const latest = useRef(0);

  const run = useCallback(async (pull = false) => {
    const call = ++latest.current;
    if (pull) setRefreshing(true);
    try {
      const value = await fnRef.current();
      // A response that arrives after a newer load started is discarded, so the screen never shows older data.
      if (call !== latest.current) return;
      setData(value);
      setError(null);
    } catch (e) {
      if (call === latest.current) setError(errorMessage(e));
    } finally {
      if (call === latest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, deps);

  useFocusEffect(
    useCallback(() => {
      if (!wait) run();
    }, [run, wait]),
  );

  return { data, error, loading, refreshing, reload: () => run(), refresh: () => run(true), setData };
}
