import { describe, expect, test } from 'bun:test';
import { withTimeout } from '../lib/timeout';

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
