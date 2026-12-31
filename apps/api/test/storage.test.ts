import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { S3Client } from 'bun';
import { productionConfigProblems } from '../src/lib/config-check';
import { LocalStorage, S3Storage, type Storage, storageFromEnv } from '../src/lib/storage';

const dir = await mkdtemp(path.join(tmpdir(), 'hostels-storage-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

/** S3 settings for the local MinIO started by `docker compose --profile s3 up -d`. */
const s3 = process.env.S3_TEST_ENDPOINT
  ? { bucket: process.env.S3_TEST_BUCKET ?? 'hostels-test', endpoint: process.env.S3_TEST_ENDPOINT, region: 'us-east-1', accessKeyId: 'minioadmin', secretAccessKey: 'minioadmin' }
  : null;

const stores: [string, () => Storage][] = [['local disk', () => new LocalStorage(dir)]];
if (s3) stores.push(['S3 bucket', () => new S3Storage(new S3Client(s3))]);
else console.warn('storage.test.ts: S3_TEST_ENDPOINT is not set, so the S3 store contract did not run.');

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
let n = 0;
const freshKey = (ext: string) => `contract_${process.pid}_${Date.now()}_${n++}.${ext}`;

describe.each(stores)('photo store contract: %s', (_name, make) => {
  const store = make();

  test('a stored photo reads back byte for byte with the type its extension names', async () => {
    for (const [ext, type] of [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']] as const) {
      const key = freshKey(ext);
      await store.put(key, JPEG);
      const got = await store.get(key);
      expect(got?.contentType).toBe(type);
      expect([...got!.data]).toEqual([...JPEG]);
      await store.remove(key);
    }
  });

  test('a missing photo reads as null, and removing it twice is harmless', async () => {
    const key = freshKey('jpg');
    expect(await store.get(key)).toBeNull();
    await store.put(key, JPEG);
    await store.remove(key);
    await store.remove(key);
    expect(await store.get(key)).toBeNull();
  });

  test('a key outside the stored key shape is never read or removed', async () => {
    for (const key of ['../secret.jpg', 'a/b.jpg', 'photo.gif', 'UPPER.jpg', '', 'x.jpg/..']) {
      expect(await store.get(key)).toBeNull();
      await store.remove(key);
    }
  });

  test('a rewrite under the same key replaces the bytes', async () => {
    const key = freshKey('png');
    await store.put(key, JPEG);
    await store.put(key, new Uint8Array([9, 9]));
    expect([...(await store.get(key))!.data]).toEqual([9, 9]);
    await store.remove(key);
  });

  test('twenty concurrent writes all read back', async () => {
    const keys = Array.from({ length: 20 }, () => freshKey('webp'));
    await Promise.all(keys.map((k, i) => store.put(k, new Uint8Array([i]))));
    const read = await Promise.all(keys.map((k) => store.get(k)));
    expect(read.map((r) => r?.data[0])).toEqual(keys.map((_, i) => i));
    await Promise.all(keys.map((k) => store.remove(k)));
  });
});

describe('choosing the photo store', () => {
  test('local disk unless STORAGE is s3', () => {
    expect(storageFromEnv({})).toBeInstanceOf(LocalStorage);
    expect(storageFromEnv({ STORAGE: 'local' })).toBeInstanceOf(LocalStorage);
    expect(storageFromEnv({ STORAGE: 's3', S3_BUCKET: 'b', S3_ENDPOINT: 'http://localhost:9100' })).toBeInstanceOf(S3Storage);
  });

  const prod = { NODE_ENV: 'production' };
  const s3Problem = (e: Record<string, string>) => productionConfigProblems({ ...prod, ...e }).filter((p) => p.startsWith('STORAGE'));

  test('production refuses an unknown store and an S3 store with missing settings', () => {
    expect(s3Problem({ STORAGE: 'disk' })).toEqual(['STORAGE must be local or s3 (got "disk").']);
    expect(s3Problem({ STORAGE: 's3', S3_BUCKET: 'b', S3_ENDPOINT: 'https://s3.example.com', S3_REGION: 'auto', S3_ACCESS_KEY_ID: 'id' })).toEqual([
      'STORAGE is s3 but S3_SECRET_ACCESS_KEY is not set.',
    ]);
    expect(s3Problem({ STORAGE: 's3' })[0]).toBe('STORAGE is s3 but S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY are not set.');
  });

  test('production accepts local disk, an unset store and a complete S3 store', () => {
    expect(s3Problem({})).toEqual([]);
    expect(s3Problem({ STORAGE: 'local' })).toEqual([]);
    expect(s3Problem({ STORAGE: 's3', S3_BUCKET: 'b', S3_ENDPOINT: 'https://s3.example.com', S3_REGION: 'auto', S3_ACCESS_KEY_ID: 'id', S3_SECRET_ACCESS_KEY: 'secret' })).toEqual([]);
  });
});
