import type Stripe from "stripe"
import { prisma } from "@/lib/prisma"

export type PaidTier = "standard" | "premium"

/** Map a Stripe price to our tier. Unknown prices never grant paid access. */
export function tierForPriceId(priceId: string | null | undefined): PaidTier | null {
  if (!priceId) return null
  if (priceId === process.env.STRIPE_STANDARD_PRICE_ID) return "standard"
  if (priceId === process.env.STRIPE_PREMIUM_PRICE_ID) return "premium"
  return null
}

// Statuses after which the subscription can never become active again.
const ENDED_STATUSES = new Set(["canceled", "incomplete_expired"])
const PAYING_STATUSES = new Set(["active", "trialing"])

export interface SyncResult {
  userId: string | null
  tier?: string
  status?: string
  skipped?: string
}

/**
 * Pull the subscription's current state from Stripe and write it to the user.
 *
 * Always re-fetches instead of trusting an event payload: webhook payloads use the API
 * version the endpoint was created with (which may differ from the SDK's), and events can
 * arrive out of order or more than once. Fetching current state makes every call idempotent.
 */
export async function syncSubscription(
  stripe: Stripe,
  subscriptionId: string,
  hintUserId?: string | null
): Promise<SyncResult> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId)
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id

  // Find the user: by Stripe customer first, then by the userId we attached ourselves.
  let user = await prisma.user.findFirst({
    where: { stripeCustomerId: customerId },
    select: { id: true, stripeSubscriptionId: true },
  })
  const fallbackId = hintUserId || sub.metadata?.userId
  if (!user && fallbackId) {
    user = await prisma.user.findUnique({
      where: { id: fallbackId },
      select: { id: true, stripeSubscriptionId: true },
    })
  }
  if (!user) {
    console.error("[Stripe sync] No user for subscription", { subscriptionId, customerId })
    return { userId: null, skipped: "user-not-found" }
  }

  // If the user has moved to a different subscription, an older one ending must not
  // downgrade them. Only a currently-paying subscription may take over.
  if (
    user.stripeSubscriptionId &&
    user.stripeSubscriptionId !== sub.id &&
    !PAYING_STATUSES.has(sub.status)
  ) {
    return { userId: user.id, skipped: "not-current-subscription" }
  }

  const priceId = sub.items.data[0]?.price?.id
  const paidTier = tierForPriceId(priceId)
  if (!paidTier) {
    console.error("[Stripe sync] Subscription price does not match STRIPE_STANDARD/PREMIUM_PRICE_ID", {
      subscriptionId,
      priceId,
    })
  }

  const ended = ENDED_STATUSES.has(sub.status)
  const tier = ended || !paidTier ? "free" : paidTier
  const status = ended ? "inactive" : sub.status

  await prisma.user.update({
    where: { id: user.id },
    data: {
      subscriptionTier: tier,
      subscriptionStatus: status,
      stripeCustomerId: customerId,
      stripeSubscriptionId: ended ? null : sub.id,
      subscriptionStartDate: new Date(sub.start_date * 1000),
      subscriptionEndDate: ended ? null : new Date(sub.current_period_end * 1000),
    },
  })

  return { userId: user.id, tier, status }
}

/** Handle one verified webhook event. Throws on failure so the route returns 500 and Stripe retries. */
export async function handleStripeEvent(stripe: Stripe, event: Stripe.Event): Promise<SyncResult | null> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session
      if (session.mode !== "subscription" || !session.subscription) return null
      const subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id
      return syncSubscription(stripe, subId, session.client_reference_id || session.metadata?.userId)
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed": {
      const sub = event.data.object as Stripe.Subscription
      return syncSubscription(stripe, sub.id)
    }
    default:
      return null
  }
}
