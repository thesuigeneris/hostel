import { router as rootRouter, useRouter } from 'expo-router';
import { useLayoutEffect } from 'react';
import { liveBinding } from './liveBinding';

const binding = liveBinding<ReturnType<typeof useRouter>>();

/** Binds the router of the navigation tree on screen, so a tree torn down after its replacement cannot unbind it. */
export function RouterBridge() {
  const mine = useRouter();
  useLayoutEffect(() => binding.bind(mine), [mine]);
  return null;
}

/** The app-wide router, resolved through the tree on screen so it keeps working when Android recreates the activity. */
export const router = new Proxy(rootRouter, { get: (fallback, key) => Reflect.get(binding.current() ?? fallback, key) });
