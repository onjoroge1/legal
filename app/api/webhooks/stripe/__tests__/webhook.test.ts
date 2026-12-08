/**
 * @jest-environment node
 */
import Stripe from "stripe"

const handleStripeEvent = jest.fn()
jest.mock("@/lib/stripe-subscriptions", () => ({ handleStripeEvent: (...a: unknown[]) => handleStripeEvent(...a) }))

// Real Stripe SDK: signatures are generated and verified for real (no network needed).
const realStripe = new Stripe("sk_test_dummy", { apiVersion: "2025-02-24.acacia" })
jest.mock("@/lib/stripe", () => ({
  ...jest.requireActual("@/lib/stripe"),
  getStripe: () => realStripe,
}))

import { POST } from "../route"

const SECRET = "whsec_test_secret"
const payload = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } })
const req = (body: string, signature?: string) =>
  new Request("http://localhost/api/webhooks/stripe", {
    method: "POST",
    headers: signature ? { "stripe-signature": signature } : {},
    body,
  })
const sign = (body: string, secret = SECRET) => realStripe.webhooks.generateTestHeaderString({ payload: body, secret })

beforeEach(() => {
  handleStripeEvent.mockReset()
  process.env.STRIPE_WEBHOOK_SECRET = SECRET
})

describe("POST /api/webhooks/stripe", () => {
  // The committed prod env file has STRIPE_WEBHOOK_SECRET="your_str..." — a placeholder.
  it.each([undefined, "your_stripe_webhook_secret"])("returns 500 when the secret is %s", async (secret) => {
    if (secret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET
    else process.env.STRIPE_WEBHOOK_SECRET = secret
    const res = await POST(req(payload, sign(payload)))
    expect(res.status).toBe(500)
    expect(handleStripeEvent).not.toHaveBeenCalled()
  })

  it("rejects a missing signature", async () => {
    expect((await POST(req(payload))).status).toBe(400)
  })

  it("rejects a payload signed with a different secret", async () => {
    expect((await POST(req(payload, sign(payload, "whsec_other")))).status).toBe(400)
    expect(handleStripeEvent).not.toHaveBeenCalled()
  })

  it("rejects a tampered payload", async () => {
    const sig = sign(payload)
    expect((await POST(req(payload.replace("sub_1", "sub_2"), sig))).status).toBe(400)
  })

  it("accepts a correctly signed event and hands it to the handler", async () => {
    handleStripeEvent.mockResolvedValue({ userId: "u1", tier: "standard", status: "active" })
    const res = await POST(req(payload, sign(payload)))
    expect(res.status).toBe(200)
    expect(handleStripeEvent.mock.calls[0][1]).toMatchObject({ id: "evt_1", type: "customer.subscription.updated" })
  })

  it("returns 500 when handling fails so Stripe retries", async () => {
    handleStripeEvent.mockRejectedValue(new Error("db down"))
    expect((await POST(req(payload, sign(payload)))).status).toBe(500)
  })
})
