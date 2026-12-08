/**
 * @jest-environment node
 */
jest.mock("@/lib/prisma", () => ({ prisma: {} }))
import jwt from "jsonwebtoken"
import { createSigningToken, verifySigningToken, signatureInputProblem, isValidEmail, hashContent, clientIp } from "@/lib/signing"

const SECRET = "test-secret-at-least-16-chars"
const ok = { signature: "Jane Doe", signerName: "Jane Doe", consent: true }

beforeEach(() => {
  process.env.JWT_SECRET = SECRET
})

describe("signing tokens", () => {
  it("round-trips document and party ids", () => {
    const t = createSigningToken("doc1", "party1")
    expect(verifySigningToken(t)).toEqual({ ok: true, documentId: "doc1", partyId: "party1" })
  })

  it("expires after 14 days", () => {
    const p = jwt.decode(createSigningToken("d", "p")) as jwt.JwtPayload
    expect(p.exp! - p.iat!).toBe(14 * 24 * 3600)
  })

  it("rejects a token forged with the old hard-coded fallback secret", () => {
    const forged = jwt.sign({ documentId: "d", partyId: "p", purpose: "sign" }, "your-secret-key")
    expect(verifySigningToken(forged)).toEqual({ ok: false, reason: "invalid" })
  })

  it("rejects tokens minted for another purpose or without ids", () => {
    expect(verifySigningToken(jwt.sign({ documentId: "d", partyId: "p" }, SECRET))).toEqual({ ok: false, reason: "invalid" })
    expect(verifySigningToken(jwt.sign({ purpose: "sign", documentId: "d" }, SECRET))).toEqual({ ok: false, reason: "invalid" })
    expect(verifySigningToken("garbage")).toEqual({ ok: false, reason: "invalid" })
  })

  it("rejects alg=none tokens", () => {
    const none = jwt.sign({ purpose: "sign", documentId: "d", partyId: "p" }, "", { algorithm: "none" } as any)
    expect(verifySigningToken(none)).toEqual({ ok: false, reason: "invalid" })
  })

  it("reports expiry separately", () => {
    const old = jwt.sign({ purpose: "sign", documentId: "d", partyId: "p", exp: Math.floor(Date.now() / 1000) - 10 }, SECRET)
    expect(verifySigningToken(old)).toEqual({ ok: false, reason: "expired" })
  })

  it.each([undefined, "", "short", "your-secret-key"])("refuses to work with JWT_SECRET=%p", (s) => {
    if (s === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = s
    expect(() => createSigningToken("d", "p")).toThrow(/JWT_SECRET/)
    expect(() => verifySigningToken("x.y.z")).toThrow(/JWT_SECRET/)
  })
})

describe("signatureInputProblem", () => {
  it("accepts a typed signature with consent and name", () => {
    expect(signatureInputProblem(ok)).toBeNull()
    expect(signatureInputProblem({ ...ok, signature: "data:image/png;base64,iVBORw0KGgo=" })).toBeNull()
  })
  it("requires explicit consent === true", () => {
    expect(signatureInputProblem({ ...ok, consent: undefined })).toMatch(/agree/)
    expect(signatureInputProblem({ ...ok, consent: "true" })).toMatch(/agree/)
  })
  it("requires a typed name", () => {
    expect(signatureInputProblem({ ...ok, signerName: " " })).toMatch(/name/)
    expect(signatureInputProblem({ ...ok, signerName: "x".repeat(201) })).toMatch(/too long/)
  })
  it("rejects empty, oversized, and non-image data URLs", () => {
    expect(signatureInputProblem({ ...ok, signature: "" })).toMatch(/signature/)
    expect(signatureInputProblem({ ...ok, signature: "a".repeat(300_001) })).toMatch(/too large/)
    expect(signatureInputProblem({ ...ok, signature: "data:text/html;base64,PHNjcmlwdD4=" })).toMatch(/image/)
  })
})

describe("helpers", () => {
  it("validates emails", () => {
    expect(isValidEmail("a@b.co")).toBe(true)
    for (const bad of ["", "a@b", "a b@c.d", "<a@b.c>", 3, null]) expect(isValidEmail(bad)).toBe(false)
  })
  it("hashes content deterministically and distinctly", () => {
    expect(hashContent("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    expect(hashContent("abc ")).not.toBe(hashContent("abc"))
  })
  it("takes the first forwarded IP", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } }))).toBe("1.2.3.4")
    expect(clientIp(new Request("http://x"))).toBeNull()
  })
})
