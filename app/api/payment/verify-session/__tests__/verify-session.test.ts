/**
 * @jest-environment node
 */
const getServerSession = jest.fn()
jest.mock("next-auth", () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock("@/lib/auth", () => ({ authOptions: {} }))
jest.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, stripeCustomerId: where.id === "u1" ? "cus_1" : null })) } },
}))
const retrieve = jest.fn()
jest.mock("@/lib/stripe", () => ({ getStripe: () => ({ checkout: { sessions: { retrieve } } }) }))
const syncSubscription = jest.fn()
jest.mock("@/lib/stripe-subscriptions", () => ({ syncSubscription: (...a: unknown[]) => syncSubscription(...a) }))

import { POST } from "../route"

const call = (body: unknown) =>
  POST(new Request("http://localhost/api/payment/verify-session", { method: "POST", body: JSON.stringify(body) }))
const completed = { status: "complete", mode: "subscription", subscription: "sub_1", client_reference_id: "u1", customer: "cus_1", metadata: { userId: "u1" } }

beforeEach(() => {
  jest.clearAllMocks()
  getServerSession.mockResolvedValue({ user: { id: "u1" } })
  syncSubscription.mockResolvedValue({ userId: "u1", tier: "standard", status: "active" })
})

describe("POST /api/payment/verify-session", () => {
  it("requires login", async () => {
    getServerSession.mockResolvedValue(null)
    expect((await call({ sessionId: "cs_1" })).status).toBe(401)
  })

  it("rejects a malformed session id without calling Stripe", async () => {
    expect((await call({ sessionId: "sub_1" })).status).toBe(400)
    expect(retrieve).not.toHaveBeenCalled()
  })

  it("confirms the signed-in user's completed checkout", async () => {
    retrieve.mockResolvedValue(completed)
    const res = await call({ sessionId: "cs_1" })
    expect(await res.json()).toEqual({ confirmed: true, tier: "standard", status: "active" })
    expect(syncSubscription).toHaveBeenCalledWith(expect.anything(), "sub_1", "u1")
  })

  it("refuses someone else's checkout session", async () => {
    getServerSession.mockResolvedValue({ user: { id: "u2" } })
    retrieve.mockResolvedValue(completed)
    expect((await call({ sessionId: "cs_1" })).status).toBe(404)
    expect(syncSubscription).not.toHaveBeenCalled()
  })

  it("does not grant anything for an unfinished checkout", async () => {
    retrieve.mockResolvedValue({ ...completed, status: "open", subscription: null })
    expect(await (await call({ sessionId: "cs_1" })).json()).toEqual({ confirmed: false, status: "open" })
    expect(syncSubscription).not.toHaveBeenCalled()
  })
})
