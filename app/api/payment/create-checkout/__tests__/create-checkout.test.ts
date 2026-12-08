/**
 * @jest-environment node
 */
let session: any = { user: { id: "u1", email: "a@example.com" } }
let user: any
jest.mock("next-auth", () => ({ getServerSession: jest.fn(async () => session) }))
jest.mock("@/lib/auth", () => ({ authOptions: {} }))
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async () => user),
      update: jest.fn(async ({ data }: any) => Object.assign(user, data)),
    },
  },
}))
const createSession = jest.fn(async (_args: any) => ({ url: "https://checkout.stripe.com/c/pay/cs_test_1" }))
const createCustomer = jest.fn(async (_args: any) => ({ id: "cus_new" }))
jest.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: createSession } }, customers: { create: createCustomer } }),
}))

import { POST } from "../route"

const post = (body: unknown) =>
  POST(new Request("https://app.test/api/payment/create-checkout", { method: "POST", body: JSON.stringify(body) }))

beforeEach(() => {
  session = { user: { id: "u1", email: "a@example.com" } }
  user = { stripeCustomerId: null, subscriptionTier: "free", subscriptionStatus: "inactive" }
  process.env.STRIPE_STANDARD_PRICE_ID = "price_std"
  process.env.STRIPE_PREMIUM_PRICE_ID = "price_prem"
  delete process.env.NEXT_PUBLIC_APP_URL
  createSession.mockClear()
  createCustomer.mockClear()
})

it("requires login", async () => {
  session = null
  expect((await post({ tier: "premium" })).status).toBe(401)
})

it.each([{}, { tier: "free" }, { tier: "enterprise" }, { tier: 1 }])("rejects bad tier %p", async (body) => {
  expect((await post(body)).status).toBe(400)
  expect(createSession).not.toHaveBeenCalled()
})

it("reports a missing price config as unavailable, not as a bad tier", async () => {
  delete process.env.STRIPE_PREMIUM_PRICE_ID
  const res = await post({ tier: "premium" })
  expect(res.status).toBe(503)
  expect((await res.json()).error).toMatch(/isn't available/)
  expect(createSession).not.toHaveBeenCalled()
})

it("tells an existing subscriber they're subscribed even when prices aren't configured", async () => {
  delete process.env.STRIPE_STANDARD_PRICE_ID
  delete process.env.STRIPE_PREMIUM_PRICE_ID
  user = { stripeCustomerId: "cus_1", subscriptionTier: "premium", subscriptionStatus: "active" }
  expect((await post({ tier: "standard" })).status).toBe(409)
})

it("refuses a second subscription", async () => {
  user = { stripeCustomerId: "cus_1", subscriptionTier: "standard", subscriptionStatus: "active" }
  expect((await post({ tier: "premium" })).status).toBe(409)
  expect(createSession).not.toHaveBeenCalled()
})

it("creates a subscription Checkout session for the chosen tier's price", async () => {
  const res = await post({ tier: "Premium" })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" })
  expect(createCustomer).toHaveBeenCalledTimes(1)
  const args = createSession.mock.calls[0][0]
  expect(args).toMatchObject({
    customer: "cus_new",
    mode: "subscription",
    line_items: [{ price: "price_prem", quantity: 1 }],
    client_reference_id: "u1",
    metadata: { userId: "u1", tier: "premium" },
  })
  // Falls back to the request origin when NEXT_PUBLIC_APP_URL is unset
  expect(args.success_url).toBe("https://app.test/dashboard/billing?success=true&session_id={CHECKOUT_SESSION_ID}")
})

it("reuses an existing Stripe customer", async () => {
  user.stripeCustomerId = "cus_existing"
  await post({ tier: "standard" })
  expect(createCustomer).not.toHaveBeenCalled()
  expect(createSession.mock.calls[0][0]).toMatchObject({ customer: "cus_existing", line_items: [{ price: "price_std", quantity: 1 }] })
})
