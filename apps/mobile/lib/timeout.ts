/** Settles as the promise does, or rejects with the message once `ms` pass without an answer. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** How long a location request may wait for a fix before the screen offers another way. */
export const LOCATE_TIMEOUT_MS = 15_000;

/** Settles with the location fix, or rejects with the message when the fix times out or the phone declines the request. */
export function withLocateTimeout<T>(request: Promise<T>, message: string, ms = LOCATE_TIMEOUT_MS): Promise<T> {
  return withTimeout(
    request.catch(() => {
      throw new Error(message);
    }),
    ms,
    message,
  );
}
