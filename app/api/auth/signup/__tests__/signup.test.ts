/**
 * @jest-environment node
 */
const create = jest.fn()
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: (...args: unknown[]) => create(...args),
    },
  },
}))
jest.mock("@/lib/email", () => ({ sendVerificationEmail: jest.fn().mockResolvedValue(undefined) }))

import { POST } from "../route"

function signupRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

describe("POST /api/auth/signup", () => {
  beforeEach(() => {
    create.mockReset()
    create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "u1", ...data }))
  })

  it.each(["standard", "premium", "enterprise"])(
    "ignores a client-supplied plan=%s and creates a free account",
    async (plan) => {
      const res = await POST(signupRequest({ name: "A", email: "a@example.com", password: "pw123456", plan }))
      expect(res.status).toBe(201)
      expect(create).toHaveBeenCalledTimes(1)
      const data = create.mock.calls[0][0].data
      expect(data.subscriptionTier).toBe("free")
      expect(data.subscriptionStatus).toBe("active")
    }
  )
})
