import crypto from "crypto";
import { env } from "../config";

export function generateOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

/** HMAC so a leaked DB row cannot be brute-forced without the server secret. */
export function hashOtp(code: string, challengeContext: string): string {
  return crypto.createHmac("sha256", env.JWT_SECRET).update(`${challengeContext}:${code}`).digest("hex");
}

export function otpMatches(code: string, challengeContext: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(code, challengeContext), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
