import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync, lstatSync } from "node:fs";
import path from "node:path";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes: Buffer) {
  let bits = 0,
    value = 0,
    result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}
function unbase32(value: string) {
  let bits = 0,
    n = 0;
  const bytes = [];
  for (const c of value) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw new Error("Invalid authenticator secret.");
    n = (n << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bytes.push((n >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}
export function totp(secret: string, epoch = Date.now()) {
  const counter = Math.floor(epoch / 30000),
    buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", unbase32(secret)).update(buf).digest(),
    offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
export function totpCounter(
  secret: string,
  code: string,
  last = -1,
  epoch = Date.now(),
) {
  if (!/^\d{6}$/.test(code)) return null;
  for (const skew of [-1, 0, 1]) {
    const t = epoch + skew * 30000,
      counter = Math.floor(t / 30000);
    if (
      counter > last &&
      timingSafeEqual(Buffer.from(totp(secret, t)), Buffer.from(code))
    )
      return counter;
  }
  return null;
}
export const secretHash = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export function twoFactorVault(directory: string) {
  function key() {
    const configured = process.env.INVOZIO_ENCRYPTION_KEY;
    if (configured) {
      if (!/^[a-f0-9]{64}$/i.test(configured))
        throw Object.assign(
          new Error(
            "INVOZIO_ENCRYPTION_KEY must contain 64 hexadecimal characters.",
          ),
          { status: 503 },
        );
      return Buffer.from(configured, "hex");
    }
    if (process.env.NODE_ENV === "production")
      throw Object.assign(
        new Error(
          "Configure INVOZIO_ENCRYPTION_KEY before enabling or using two-factor authentication.",
        ),
        { status: 503 },
      );
    const file = path.join(directory, "security.key");
    if (!existsSync(file))
      writeFileSync(file, randomBytes(32).toString("hex"), {
        mode: 0o600,
        flag: "wx",
      });
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error("Invalid private security key.");
    const value = readFileSync(file, "utf8");
    if (!/^[a-f0-9]{64}$/i.test(value))
      throw new Error("Invalid private security key.");
    return Buffer.from(value, "hex");
  }
  return {
    seal(value: string) {
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key(), iv);
      const encrypted = Buffer.concat([
        cipher.update(value, "utf8"),
        cipher.final(),
      ]);
      return [
        iv.toString("hex"),
        cipher.getAuthTag().toString("hex"),
        encrypted.toString("hex"),
      ].join(".");
    },
    open(value: string) {
      const [iv, tag, data] = value.split(".");
      const cipher = createDecipheriv(
        "aes-256-gcm",
        key(),
        Buffer.from(iv, "hex"),
      );
      cipher.setAuthTag(Buffer.from(tag, "hex"));
      return Buffer.concat([
        cipher.update(Buffer.from(data, "hex")),
        cipher.final(),
      ]).toString("utf8");
    },
  };
}
