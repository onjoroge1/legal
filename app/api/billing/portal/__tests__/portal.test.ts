/**
 * @jest-environment node
 */
const getServerSession = jest.fn()
jest.mock("next-auth", () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock("@/lib/auth", () => ({ authOptions: {} }))
const customers: Record<string, string | null> = { u1: "cus_1", u2: null }
jest.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: jest.fn(async ({ where }: any) => ({ stripeCustomerId: customers[where.id] })) } },
}))
const create = jest.fn()
jest.mock("@/lib/stripe", () => ({ getStripe: () => ({ billingPortal: { sessions: { create } } }) }))

import { POST } from "../route"

beforeEach(() => {
  jest.clearAllMocks()
  process.env.NEXT_PUBLIC_APP_URL = "https://app.example"
})

describe("POST /api/billing/portal", () => {
  it("requires login", async () => {
    getServerSession.mockResolvedValue(null)
    expect((await POST()).status).toBe(401)
  })

  it("opens the portal for the signed-in user's own Stripe customer", async () => {
    getServerSession.mockResolvedValue({ user: { id: "u1" } })
    create.mockResolvedValue({ url: "https://billing.stripe.com/p/session/x" })
    const res = await POST()
    expect(await res.json()).toEqual({ url: "https://billing.stripe.com/p/session/x" })
    expect(create).toHaveBeenCalledWith({ customer: "cus_1", return_url: "https://app.example/dashboard/billing" })
  })

  it("refuses a user with no billing account", async () => {
    getServerSession.mockResolvedValue({ user: { id: "u2" } })
    expect((await POST()).status).toBe(400)
    expect(create).not.toHaveBeenCalled()
  })

  it("returns 503 when Stripe refuses (e.g. portal not configured)", async () => {
    getServerSession.mockResolvedValue({ user: { id: "u1" } })
    create.mockRejectedValue(new Error("No configuration provided and your live mode default configuration has not been created."))
    expect((await POST()).status).toBe(503)
  })
})
