/**
 * @jest-environment node
 */
import { compare } from "bcryptjs"

type U = { id: string; email: string; name: string; password: string; resetToken: string | null; resetTokenExpiry: Date | null; lastPasswordChange?: Date | null }
const users: U[] = []
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async ({ where }: any) => users.find((u) => u.email === where.email) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(users.find((u) => u.id === where.id)!, data)),
      // Emulates Postgres semantics of the conditional update the route relies on.
      updateMany: jest.fn(async ({ where, data }: any) => {
        const hits = users.filter(
          (u) => u.resetToken === where.resetToken && u.resetTokenExpiry && u.resetTokenExpiry > where.resetTokenExpiry.gt
        )
        hits.forEach((u) => Object.assign(u, data))
        return { count: hits.length }
      }),
    },
  },
}))
const sendPasswordResetEmail = jest.fn()
jest.mock("@/lib/email", () => ({ sendPasswordResetEmail: (...a: unknown[]) => sendPasswordResetEmail(...a) }))

import { POST as forgot } from "../../forgot-password/route"
import { POST as reset } from "../route"
import { hashResetToken, isWellFormedResetToken, passwordProblem } from "@/lib/password-reset"

const post = (fn: (r: Request) => Promise<Response>, body: unknown) =>
  fn(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) }))

beforeEach(() => {
  users.length = 0
  users.push({ id: "u1", email: "a@example.com", name: "A", password: "old-hash", resetToken: null, resetTokenExpiry: null })
  sendPasswordResetEmail.mockReset().mockResolvedValue(undefined)
})

async function requestLink(): Promise<string> {
  const res = await post(forgot, { email: "a@example.com" })
  expect(res.status).toBe(200)
  return sendPasswordResetEmail.mock.calls.at(-1)[0].resetToken
}

describe("forgot-password", () => {
  it("emails a raw token but stores only its hash, expiring in ~1 hour", async () => {
    const token = await requestLink()
    expect(isWellFormedResetToken(token)).toBe(true)
    expect(users[0].resetToken).toBe(hashResetToken(token))
    expect(users[0].resetToken).not.toBe(token)
    const mins = (users[0].resetTokenExpiry!.getTime() - Date.now()) / 60000
    expect(mins).toBeGreaterThan(59)
    expect(mins).toBeLessThanOrEqual(60)
  })

  it("gives the same answer for unknown emails and for email failures", async () => {
    const known = await (await post(forgot, { email: "a@example.com" })).json()
    const unknown = await post(forgot, { email: "nobody@example.com" })
    sendPasswordResetEmail.mockRejectedValueOnce(new Error("resend down"))
    const failed = await post(forgot, { email: "a@example.com" })
    expect(unknown.status).toBe(200)
    expect(failed.status).toBe(200)
    expect(await unknown.json()).toEqual(known)
    expect(await failed.json()).toEqual(known)
  })
})

describe("reset-password", () => {
  it("sets the new password, clears the token, and the link works only once", async () => {
    const token = await requestLink()
    const res = await post(reset, { token, password: "new-password-1" })
    expect(res.status).toBe(200)
    expect(await compare("new-password-1", users[0].password)).toBe(true)
    expect(users[0]).toMatchObject({ resetToken: null, resetTokenExpiry: null })
    expect(users[0].lastPasswordChange).toBeInstanceOf(Date)

    const again = await post(reset, { token, password: "another-password" })
    expect(again.status).toBe(400)
    expect(await compare("new-password-1", users[0].password)).toBe(true)
  })

  it("rejects an expired link", async () => {
    const token = await requestLink()
    users[0].resetTokenExpiry = new Date(Date.now() - 1000)
    expect((await post(reset, { token, password: "new-password-1" })).status).toBe(400)
    expect(users[0].password).toBe("old-hash")
  })

  it("an older link stops working once a newer one is requested", async () => {
    const first = await requestLink()
    await requestLink()
    expect((await post(reset, { token: first, password: "new-password-1" })).status).toBe(400)
  })

  it("rejects the stored hash itself (a leaked DB value is not a usable link)", async () => {
    await requestLink()
    expect((await post(reset, { token: users[0].resetToken, password: "new-password-1" })).status).toBe(400)
  })

  it.each([
    [{ token: "nothex", password: "new-password-1" }, /invalid or has expired/],
    [{ password: "new-password-1" }, /invalid or has expired/],
    [{ token: "a".repeat(64), password: "short" }, /at least 8/],
    [{ token: "a".repeat(64), password: "x".repeat(73) }, /at most 72/],
  ])("validates input %#", async (body, msg) => {
    const res = await post(reset, body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(msg)
  })
})

describe("passwordProblem", () => {
  it("counts bytes, not characters, against bcrypt's 72-byte limit", () => {
    expect(passwordProblem("é".repeat(36))).toBeNull() // 72 bytes
    expect(passwordProblem("é".repeat(37))).toMatch(/at most/) // 74 bytes
  })
})
