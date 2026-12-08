/**
 * Client-safe helpers for getting a visitor from "I picked a plan" to Stripe Checkout.
 * Prices are deliberately NOT here: the amount charged is whatever the Stripe price
 * configured in STRIPE_STANDARD_PRICE_ID / STRIPE_PREMIUM_PRICE_ID says, and Stripe
 * Checkout shows it. Hard-coding amounts here is how /payment ended up advertising
 * $19.99/$29.99 while the pricing section says $49/$99.
 */
export const PAID_TIERS = ["standard", "premium"] as const
export type PaidTier = (typeof PAID_TIERS)[number]

export function paidTier(value: unknown): PaidTier | null {
  const v = typeof value === "string" ? value.trim().toLowerCase() : ""
  return (PAID_TIERS as readonly string[]).includes(v) ? (v as PaidTier) : null
}

/** Where to send someone right after they sign up (or sign in) with a plan chosen. */
export function afterSignupPath(plan: unknown): string {
  const tier = paidTier(plan)
  if (tier) return `/payment?tier=${tier}`
  const v = typeof plan === "string" ? plan.trim().toLowerCase() : ""
  // Unknown plan names (old links, typos) still meant "I want to pay": let them pick on billing.
  return v === "" || v === "free" ? "/dashboard" : "/dashboard/billing"
}

/**
 * Only same-site relative paths are allowed as a post-login destination, so a crafted
 * link like /login?callbackUrl=https://evil.example can't bounce users off-site.
 */
export function safeCallbackUrl(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback
  }
  return value
}
