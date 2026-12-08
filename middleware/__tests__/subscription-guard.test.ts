/**
 * @jest-environment node
 */
jest.mock("@/lib/prisma", () => ({ prisma: {} }))
import { decideAccess } from "../subscription-guard"

const base = { isAdmin: false, subscriptionTier: "free", subscriptionStatus: "active", documentCount: 0 }

describe("decideAccess", () => {
  it("lets a free user create their first document", () => {
    expect(decideAccess(base).allowed).toBe(true)
  })

  it("blocks a free user after the free limit", () => {
    const r = decideAccess({ ...base, documentCount: 1 })
    expect(r.allowed).toBe(false)
    expect(r.redirectTo).toBe("/dashboard/billing")
  })

  it.each(["active", "trialing"])("gives unlimited access to a paid tier with status %s", (status) => {
    expect(decideAccess({ ...base, subscriptionTier: "premium", subscriptionStatus: status, documentCount: 50 }).allowed).toBe(true)
  })

  // The original exploit: signing up with ?plan=standard stored tier "standard" (status
  // "inactive") without payment, and the old guard only limited tier === "free".
  it.each(["inactive", "past_due", "canceled", "incomplete", "unpaid"])(
    "holds a paid tier with status %s to the free limit",
    (status) => {
      const r = decideAccess({ ...base, subscriptionTier: "standard", subscriptionStatus: status, documentCount: 1 })
      expect(r.allowed).toBe(false)
      expect(r.message).toMatch(/not active/)
    }
  )

  it("treats an unknown tier as free", () => {
    expect(decideAccess({ ...base, subscriptionTier: "enterprise", documentCount: 1 }).allowed).toBe(false)
  })

  it("always allows admins", () => {
    expect(decideAccess({ ...base, isAdmin: true, documentCount: 999 }).allowed).toBe(true)
  })
})
