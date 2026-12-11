import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Where uploaded attachments live. Local disk by default; Vercel Blob when BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN is set.
 * Files are never linked to directly: downloads go through /api/attachments/:id, which checks trip membership.
 * To use another store (S3, R2, Supabase Storage...), add an implementation of this interface.
 */
export interface FileStore {
  put(key: string, data: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}

const SAFE_KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/;
function assertKey(key: string) {
  if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error("Bad storage key");
}

function diskStore(): FileStore {
  const root = path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? path.join(process.cwd(), "data", "uploads"));
  const file = (key: string) => {
    assertKey(key);
    return path.join(root, key);
  };
  return {
    async put(key, data) {
      await mkdir(path.dirname(file(key)), { recursive: true });
      await writeFile(file(key), data);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(file(key)));
      } catch {
        return null;
      }
    },
    async remove(key) {
      await rm(file(key), { force: true });
    },
  };
}

/**
 * Vercel Blob with private access: files can only be read by the server, never by URL alone.
 * A store added from the Vercel dashboard sets BLOB_STORE_ID and the library signs requests with the
 * deployment's own identity; older stores set BLOB_READ_WRITE_TOKEN instead. Both work.
 */
function vercelBlobStore(token: string | undefined): FileStore {
  const auth = token ? { token } : {};
  return {
    async put(key, data, mime) {
      assertKey(key);
      const { put } = await import("@vercel/blob");
      await put(key, Buffer.from(data), { access: "private", contentType: mime, addRandomSuffix: false, ...auth });
    },
    async get(key) {
      assertKey(key);
      const { get } = await import("@vercel/blob");
      const res = await get(key, { access: "private", ...auth });
      if (!res || !res.stream) return null;
      return new Uint8Array(await new Response(res.stream).arrayBuffer());
    },
    async remove(key) {
      assertKey(key);
      const { del } = await import("@vercel/blob");
      await del(key, auth);
    },
  };
}

let store: FileStore | undefined;
export function getFileStore(): FileStore {
  if (!store) {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    store = token || process.env.BLOB_STORE_ID ? vercelBlobStore(token) : diskStore();
  }
  return store;
}

/** Vercel's serverless functions reject request bodies over ~4.5 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const ALLOWED_UPLOAD_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "text/plain",
]);
