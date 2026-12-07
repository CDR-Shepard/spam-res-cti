/**
 * Password hashing for the email and password sign-in: scrypt from node:crypto, a fresh
 * salt per hash, stored as `scrypt$N$r$p$<salt>$<hash>` so the cost can be raised later
 * without breaking the hashes already saved.
 */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const N = 2 ** 15;
const R = 8;
const P = 1;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
/** scrypt needs about 128 * N * r bytes; cap a stored hash's cost so a tampered row cannot ask for gigabytes. */
const MAX_MEM = 128 * 1024 * 1024;
const MAX_N = 2 ** 17;

/**
 * scrypt runs on Node's small shared thread pool (database DNS and file reads use it too), and the
 * sign-in routes need no session: at most this many run at once, the rest wait their turn, so a
 * burst of sign-in attempts cannot starve everything else.
 */
const MAX_CONCURRENT = 2;
let running = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((go) => waiting.push(go));
  else running += 1;
  try {
    return await work();
  } finally {
    // Hand the slot straight to the next in line, or free it.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

function derive(password: string, salt: Buffer, keyBytes: number, opts: ScryptOptions): Promise<Buffer> {
  return withSlot(() => new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keyBytes, { ...opts, maxmem: MAX_MEM }, (err, key) => (err ? reject(err) : resolve(key)));
  }));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, KEY_BYTES, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** false for a wrong password and for anything that is not one of our hashes; never throws on a bad stored value. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const cost = { N: Number(n), r: Number(r), p: Number(p) };
  if (![cost.N, cost.r, cost.p].every((v) => Number.isInteger(v) && v > 0) || cost.N > MAX_N || cost.r > 16 || cost.p > 4) return false;
  const want = Buffer.from(hash, 'base64url');
  if (want.length === 0) return false;
  try {
    const got = await derive(password, Buffer.from(salt, 'base64url'), want.length, cost);
    return got.length === want.length && timingSafeEqual(got, want);
  } catch {
    return false;
  }
}
