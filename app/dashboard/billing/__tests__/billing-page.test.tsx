import { render, screen, waitFor, fireEvent } from "@testing-library/react"
import BillingPage from "../page"

jest.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: jest.fn() }) }))

type Sub = { tier: string; status: string; endDate: string | null; cancelAtPeriodEnd?: boolean; hasBillingAccount?: boolean }

function mockFetch(subscription: Sub) {
  const calls: { url: string; init?: RequestInit }[] = []
  global.fetch = jest.fn(async (url: any, init?: any) => {
    calls.push({ url: String(url), init })
    const body =
      String(url) === "/api/billing/subscription"
        ? { subscription: { startDate: null, ...subscription }, billingHistory: [], paymentMethods: [] }
        : String(url) === "/api/billing/portal"
        ? { url: "https://billing.stripe.com/p/session/x" }
        : { url: "https://checkout.stripe.com/c/pay/x" }
    return { ok: true, json: async () => body } as Response
  }) as any
  return calls
}

let assigned: string | null
beforeEach(() => {
  assigned = null
  // jsdom doesn't navigate; capture where the page sends the browser.
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { search: "", set href(v: string) { assigned = v }, get href() { return "http://localhost/dashboard/billing" } },
  })
})

describe("Billing page", () => {
  it("shows the manage/cancel button for a paying customer and opens the Stripe portal", async () => {
    const calls = mockFetch({ tier: "standard", status: "active", endDate: "2027-01-08T00:00:00.000Z", hasBillingAccount: true })
    render(<BillingPage />)
    const btn = await screen.findByRole("button", { name: /manage or cancel subscription/i })
    expect(screen.getByText(/renews on/i)).toBeInTheDocument()
    fireEvent.click(btn)
    await waitFor(() => expect(assigned).toBe("https://billing.stripe.com/p/session/x"))
    expect(calls.some((c) => c.url === "/api/billing/portal" && c.init?.method === "POST")).toBe(true)
  })

  it("sends a paying customer's plan-change click to the portal, not a second checkout", async () => {
    const calls = mockFetch({ tier: "standard", status: "active", endDate: null, hasBillingAccount: true })
    render(<BillingPage />)
    await screen.findByRole("button", { name: /manage or cancel subscription/i })
    const premium = screen.getAllByRole("button", { name: /^upgrade$/i }).pop()!
    fireEvent.click(premium)
    await waitFor(() => expect(assigned).toBe("https://billing.stripe.com/p/session/x"))
    expect(calls.some((c) => c.url === "/api/payment/create-checkout")).toBe(false)
  })

  it("shows 'Cancels on' after the customer cancelled in the portal", async () => {
    mockFetch({ tier: "premium", status: "active", endDate: "2027-01-08T00:00:00.000Z", cancelAtPeriodEnd: true, hasBillingAccount: true })
    render(<BillingPage />)
    expect(await screen.findByText(/cancels on/i)).toBeInTheDocument()
  })

  it("free user without a Stripe customer: no portal button, upgrade goes to checkout", async () => {
    const calls = mockFetch({ tier: "free", status: "active", endDate: null, hasBillingAccount: false })
    render(<BillingPage />)
    const upgrade = (await screen.findAllByRole("button", { name: /^upgrade$/i }))[0]
    expect(screen.queryByRole("button", { name: /manage|view invoices/i })).toBeNull()
    fireEvent.click(upgrade)
    await waitFor(() => expect(assigned).toBe("https://checkout.stripe.com/c/pay/x"))
    expect(calls.some((c) => c.url === "/api/payment/create-checkout")).toBe(true)
  })
})
