import Stripe from "stripe"

let client: Stripe | null = null

/** Shared Stripe client, pinned to the API version the installed SDK (17.7.0) is typed for. */
export function getStripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set")
    client = new Stripe(key, { apiVersion: "2025-02-24.acacia" })
  }
  return client
}

/** True when the configured signing secret is missing or an obvious placeholder. */
export function webhookSecretProblem(secret: string | undefined): string | null {
  if (!secret) return "STRIPE_WEBHOOK_SECRET is not set"
  if (!secret.startsWith("whsec_")) return "STRIPE_WEBHOOK_SECRET does not look like a Stripe signing secret (whsec_...)"
  return null
}
