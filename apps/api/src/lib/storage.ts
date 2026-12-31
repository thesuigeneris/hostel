import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { S3Client } from 'bun';

export interface Storage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<{ data: Uint8Array<ArrayBuffer>; contentType: string } | null>;
  /** Deletes the file; a key that is not there is fine (erasing twice is harmless). */
  remove(key: string): Promise<void>;
}

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const STORED_KEY = /^[a-z0-9_]+\.(jpg|png|webp)$/;

/** Settings an S3 compatible bucket needs, read from the environment. */
export const S3_SETTINGS = ['S3_BUCKET', 'S3_ENDPOINT', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const;

/** Stores files in an S3 compatible bucket so every API instance reads and writes the same photos. */
export class S3Storage implements Storage {
  constructor(private client: S3Client) {}

  async put(key: string, data: Uint8Array): Promise<void> {
    await this.client.write(key, data, { type: TYPES[key.split('.').pop()!] });
  }

  async get(key: string) {
    if (!STORED_KEY.test(key)) return null;
    try {
      const data = new Uint8Array(await this.client.file(key).arrayBuffer());
      return { data, contentType: TYPES[key.split('.').pop()!]! };
    } catch (e) {
      if ((e as { code?: string }).code === 'NoSuchKey') return null;
      throw e;
    }
  }

  async remove(key: string) {
    if (!STORED_KEY.test(key)) return;
    await this.client.delete(key);
  }
}

/** Builds the store named by `STORAGE`: `s3` for a shared bucket, otherwise local disk. */
export function storageFromEnv(e: Record<string, string | undefined> = process.env): Storage {
  if (e.STORAGE !== 's3') return new LocalStorage();
  return new S3Storage(
    new S3Client({ bucket: e.S3_BUCKET, endpoint: e.S3_ENDPOINT, region: e.S3_REGION, accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY }),
  );
}

/** Stores files on local disk; `routes/uploads.ts` serves them. */
export class LocalStorage implements Storage {
  // An empty UPLOAD_DIR= (as in .env.example) means the default, like an unset one.
  constructor(private dir = process.env.UPLOAD_DIR?.trim() || fileURLToPath(new URL('../../uploads', import.meta.url))) {}

  async put(key: string, data: Uint8Array): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(path.join(this.dir, key), data);
  }

  async get(key: string) {
    if (!/^[a-z0-9_]+\.(jpg|png|webp)$/.test(key)) return null;
    try {
      const data = await readFile(path.join(this.dir, key));
      // A view over the same bytes: copying them doubled the memory every photo read held.
      // readFile never returns shared memory, so the ArrayBuffer cast is sound.
      return { data: new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), contentType: TYPES[key.split('.').pop()!]! };
    } catch {
      return null;
    }
  }

  async remove(key: string) {
    if (!/^[a-z0-9_]+\.(jpg|png|webp)$/.test(key)) return;
    await rm(path.join(this.dir, key), { force: true });
  }
}

export const storage: Storage = storageFromEnv();

/** Detects the image type from its first bytes, ignoring the declared type and file name. */
export function sniffImage(bytes: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'png';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}
