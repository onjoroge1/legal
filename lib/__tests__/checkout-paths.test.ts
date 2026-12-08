import { afterSignupPath, paidTier, safeCallbackUrl } from "@/lib/checkout-paths"

describe("paidTier", () => {
  it("accepts the two paid tiers, case-insensitively", () => {
    expect(paidTier("standard")).toBe("standard")
    expect(paidTier("Premium")).toBe("premium")
  })
  it.each(["free", "", "enterprise", undefined, null, 3, "premium "+"x"])("rejects %p", (v) => {
    expect(paidTier(v)).toBeNull()
  })
})

describe("afterSignupPath", () => {
  it("sends paid plans straight to checkout and free to the dashboard", () => {
    expect(afterSignupPath("premium")).toBe("/payment?tier=premium")
    expect(afterSignupPath("Standard")).toBe("/payment?tier=standard")
    expect(afterSignupPath("free")).toBe("/dashboard")
    expect(afterSignupPath(null)).toBe("/dashboard")
    expect(afterSignupPath("pro")).toBe("/dashboard/billing")
  })
})

describe("safeCallbackUrl", () => {
  it("keeps same-site paths including the query string", () => {
    expect(safeCallbackUrl("/payment?tier=premium")).toBe("/payment?tier=premium")
  })
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null])(
    "refuses %p",
    (v) => expect(safeCallbackUrl(v)).toBe("/dashboard")
  )
})
