import { describe, expect, test } from 'bun:test';
import { withLocateTimeout, withTimeout } from '../lib/timeout';

describe('withLocateTimeout', () => {
  const ASK = "Couldn't find where you are. Tap the map or drag the pin to your gate instead.";

  test('passes on a fix that arrives in time', async () => {
    expect(await withLocateTimeout(Promise.resolve({ lat: 17.44 }), ASK, 50)).toEqual({ lat: 17.44 });
  });

  test('a request the phone declines shows the screen guidance, not the platform error', async () => {
    const declined = Promise.reject(new Error('Location request failed due to unsatisfied device settings'));
    await expect(withLocateTimeout(declined, ASK, 50)).rejects.toThrow(ASK);
  });

  test('no fix within the time shows the same guidance', async () => {
    await expect(withLocateTimeout(new Promise(() => undefined), ASK, 20)).rejects.toThrow(ASK);
  });
});

describe('withTimeout', () => {
  test('passes on a value that arrives in time', async () => {
    expect(await withTimeout(Promise.resolve(7), 50, 'late')).toBe(7);
  });

  test('passes on an error that arrives in time, not the timeout message', async () => {
    await expect(withTimeout(Promise.reject(new Error('denied')), 50, 'late')).rejects.toThrow('denied');
  });

  test('rejects with the message when no answer comes', async () => {
    await expect(withTimeout(new Promise(() => undefined), 20, 'No fix yet')).rejects.toThrow('No fix yet');
  });

  test('an answer after the time ran out changes nothing', async () => {
    let answer!: (v: number) => void;
    const slow = new Promise<number>((r) => { answer = r; });
    const raced = withTimeout(slow, 10, 'late');
    await expect(raced).rejects.toThrow('late');
    answer(1);
    await expect(raced).rejects.toThrow('late');
  });
});
