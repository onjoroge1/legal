import { createHash, randomBytes } from "crypto"

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000 // 1 hour, as the email says

/** Only the SHA-256 of a reset token is stored, so a database leak doesn't expose usable links. */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export function createResetToken(now = Date.now()) {
  const token = randomBytes(32).toString("hex")
  return { token, tokenHash: hashResetToken(token), expiry: new Date(now + RESET_TOKEN_TTL_MS) }
}

export function isWellFormedResetToken(token: unknown): token is string {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token)
}

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, passwordProblem } from "./password-rules"
