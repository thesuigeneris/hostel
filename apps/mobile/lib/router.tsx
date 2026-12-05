import { router as rootRouter, usePathname, useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { locationMemory } from './lastLocation';
import { liveBinding } from './liveBinding';

const binding = liveBinding<ReturnType<typeof useRouter>>();
const location = locationMemory();

/** Binds the router of the navigation tree on screen, so a tree torn down after its replacement cannot unbind it. */
export function RouterBridge() {
  const mine = useRouter();
  const pathname = usePathname();
  // A tree that opens while the runtime still holds a screen was recreated by Android, so it returns there.
  const restoreTo = useRef(location.restoreTarget(pathname));
  useLayoutEffect(() => binding.bind(mine), [mine]);
  useEffect(() => {
    const target = restoreTo.current;
    restoreTo.current = null;
    if (target) mine.push(target as never);
  }, [mine]);
  useEffect(() => location.remember(pathname), [pathname]);
  return null;
}

/** The app-wide router, resolved through the tree on screen so it keeps working when Android recreates the activity. */
export const router = new Proxy(rootRouter, { get: (fallback, key) => Reflect.get(binding.current() ?? fallback, key) });
