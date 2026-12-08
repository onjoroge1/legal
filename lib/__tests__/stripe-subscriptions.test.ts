/**
 * @jest-environment node
 */
type U = {
  id: string
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  subscriptionTier: string
  subscriptionStatus: string
  subscriptionEndDate?: Date | null
}
const users: U[] = []
const pick = (u: U | undefined) => (u ? { id: u.id, stripeSubscriptionId: u.stripeSubscriptionId } : null)
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: jest.fn(async ({ where }: any) => pick(users.find((u) => u.stripeCustomerId === where.stripeCustomerId))),
      findUnique: jest.fn(async ({ where }: any) => pick(users.find((u) => u.id === where.id))),
      update: jest.fn(async ({ where, data }: any) => Object.assign(users.find((u) => u.id === where.id)!, data)),
    },
  },
}))

import { handleStripeEvent, syncSubscription, tierForPriceId } from "../stripe-subscriptions"

process.env.STRIPE_STANDARD_PRICE_ID = "price_std"
process.env.STRIPE_PREMIUM_PRICE_ID = "price_prem"

const subs: Record<string, any> = {}
const stripe: any = { subscriptions: { retrieve: jest.fn(async (id: string) => subs[id]) } }
const sub = (id: string, customer: string, price: string, status: string, metadata: Record<string, string> = {}) =>
  (subs[id] = { id, customer, status, metadata, start_date: 1_700_000_000, current_period_end: 1_800_000_000, items: { data: [{ price: { id: price } }] } })
const event = (type: string, object: any) => ({ id: "evt_" + Math.random(), type, data: { object } }) as any

beforeEach(() => {
  users.length = 0
  for (const k of Object.keys(subs)) delete subs[k]
  users.push({ id: "u1", stripeCustomerId: "cus_1", stripeSubscriptionId: null, subscriptionTier: "free", subscriptionStatus: "active" })
})

describe("tierForPriceId", () => {
  it("maps configured prices and refuses unknown ones", () => {
    expect(tierForPriceId("price_std")).toBe("standard")
    expect(tierForPriceId("price_prem")).toBe("premium")
    expect(tierForPriceId("price_other")).toBeNull()
    expect(tierForPriceId(undefined)).toBeNull()
  })
})

describe("subscription lifecycle via webhook events", () => {
  it("checkout completed -> paid tier, ids and renewal date stored", async () => {
    sub("sub_1", "cus_1", "price_std", "active")
    await handleStripeEvent(stripe, event("checkout.session.completed", { mode: "subscription", subscription: "sub_1", client_reference_id: "u1" }))
    expect(users[0]).toMatchObject({ subscriptionTier: "standard", subscriptionStatus: "active", stripeSubscriptionId: "sub_1" })
    expect(users[0].subscriptionEndDate).toEqual(new Date(1_800_000_000 * 1000))
  })

  it("finds the user by client_reference_id when no Stripe customer is stored yet", async () => {
    users[0].stripeCustomerId = null
    sub("sub_1", "cus_new", "price_prem", "active")
    await handleStripeEvent(stripe, event("checkout.session.completed", { mode: "subscription", subscription: "sub_1", client_reference_id: "u1" }))
    expect(users[0]).toMatchObject({ subscriptionTier: "premium", stripeCustomerId: "cus_new" })
  })

  it("plan change and failed payment are reflected; replaying an event is harmless", async () => {
    sub("sub_1", "cus_1", "price_std", "active")
    await handleStripeEvent(stripe, event("customer.subscription.created", subs.sub_1))
    sub("sub_1", "cus_1", "price_prem", "active")
    const upd = event("customer.subscription.updated", subs.sub_1)
    await handleStripeEvent(stripe, upd)
    await handleStripeEvent(stripe, upd)
    expect(users[0]).toMatchObject({ subscriptionTier: "premium", subscriptionStatus: "active" })
    sub("sub_1", "cus_1", "price_prem", "past_due")
    await handleStripeEvent(stripe, event("customer.subscription.updated", subs.sub_1))
    expect(users[0]).toMatchObject({ subscriptionTier: "premium", subscriptionStatus: "past_due" })
  })

  it("uses current Stripe state, not the (possibly stale) event payload", async () => {
    sub("sub_1", "cus_1", "price_std", "canceled")
    await handleStripeEvent(stripe, event("customer.subscription.updated", { id: "sub_1", status: "active" }))
    expect(users[0]).toMatchObject({ subscriptionTier: "free", subscriptionStatus: "inactive" })
  })

  it("cancellation -> back to free with the subscription cleared", async () => {
    users[0] = { ...users[0], subscriptionTier: "standard", subscriptionStatus: "active", stripeSubscriptionId: "sub_1" }
    sub("sub_1", "cus_1", "price_std", "canceled")
    await handleStripeEvent(stripe, event("customer.subscription.deleted", subs.sub_1))
    expect(users[0]).toMatchObject({ subscriptionTier: "free", subscriptionStatus: "inactive", stripeSubscriptionId: null, subscriptionEndDate: null })
  })

  it("an old subscription ending does not downgrade a user on a newer one", async () => {
    users[0] = { ...users[0], subscriptionTier: "premium", subscriptionStatus: "active", stripeSubscriptionId: "sub_new" }
    sub("sub_old", "cus_1", "price_std", "canceled")
    const r = await handleStripeEvent(stripe, event("customer.subscription.deleted", subs.sub_old))
    expect(r?.skipped).toBe("not-current-subscription")
    expect(users[0]).toMatchObject({ subscriptionTier: "premium", stripeSubscriptionId: "sub_new" })
  })

  it("an unrecognised price never grants paid access", async () => {
    sub("sub_1", "cus_1", "price_unknown", "active")
    await syncSubscription(stripe, "sub_1")
    expect(users[0].subscriptionTier).toBe("free")
  })

  it("ignores one-off payments and unrelated events", async () => {
    expect(await handleStripeEvent(stripe, event("checkout.session.completed", { mode: "payment", subscription: null }))).toBeNull()
    expect(await handleStripeEvent(stripe, event("charge.refunded", {}))).toBeNull()
  })

  it("reports (does not crash) when no user matches", async () => {
    sub("sub_x", "cus_unknown", "price_std", "active")
    expect(await syncSubscription(stripe, "sub_x")).toEqual({ userId: null, skipped: "user-not-found" })
  })
})
