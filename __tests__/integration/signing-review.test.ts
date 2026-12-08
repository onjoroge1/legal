/**
 * @jest-environment node
 *
 * Runs the real signing and review route handlers against a real Postgres database.
 * These rules depend on Postgres behaviour (JSON path filters, unique indexes, FK
 * restrictions) that mocks would only restate, so they are tested for real.
 *
 * Needs INTEGRATION_DATABASE_URL pointing at a THROWAWAY database with migrations applied
 * (`DATABASE_URL=... npx prisma migrate deploy`). Every table it touches is emptied.
 * Without it the whole file is skipped: run `npm run test:integration`.
 */
const DB = process.env.INTEGRATION_DATABASE_URL
if (DB) process.env.DATABASE_URL = DB
process.env.JWT_SECRET = "integration-secret-0123456789"
process.env.NEXT_PUBLIC_APP_URL = "https://app.test"

let currentUser: { id: string; email: string; name: string } | null = null
jest.mock("next-auth", () => ({ getServerSession: jest.fn(async () => (currentUser ? { user: currentUser } : null)) }))
jest.mock("@/lib/auth", () => ({ authOptions: {} }))
const sentSign: any[] = []
const sentReview: any[] = []
jest.mock("@/lib/email", () => ({
  sendSignatureRequestEmail: jest.fn(async (o: any) => {
    if (o.to.startsWith("bounce")) throw new Error("rejected by provider")
    sentSign.push(o)
  }),
  sendReviewRequestEmail: jest.fn(async (o: any) => {
    if (o.to.startsWith("bounce")) throw new Error("rejected by provider")
    sentReview.push(o)
  }),
}))

import { prisma } from "@/lib/prisma"
import { hashContent } from "@/lib/signing"
import { POST as sendRequest } from "@/app/api/documents/[id]/send-signature-request/route"
import { GET as signGet, POST as signPost } from "@/app/api/sign/[token]/route"
import { POST as ownerSign } from "@/app/api/documents/[id]/sign/route"
import { GET as statusGet } from "@/app/api/documents/[id]/signature-status/route"
import { GET as docGet, PUT as docPut, DELETE as docDelete } from "@/app/api/documents/[id]/route"
import { PUT as partiesPut } from "@/app/api/documents/[id]/parties/route"
import { POST as reviewPost } from "@/app/api/documents/[id]/review/route"
import { GET as reviewGet } from "@/app/api/documents/review/[token]/route"
import { POST as approve } from "@/app/api/documents/review/[token]/approve/route"
import { POST as reject } from "@/app/api/documents/review/[token]/reject/route"

const d = DB ? describe : describe.skip
const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } })
const p = <T,>(v: T) => ({ params: Promise.resolve(v) })
const tokenOf = (link: string) => link.split("/sign/")[1]
const sig = { signature: "Alice Signer", signerName: "Alice Signer", consent: true }

let owner: { id: string; email: string; name: string }
let other: { id: string; email: string; name: string }
let docId: string

d("signing and review against Postgres", () => {
  beforeAll(async () => {
    await prisma.$executeRawUnsafe(
      `TRUNCATE "DocumentSignature","DocumentCollaborator","DocumentParty","Document","User" CASCADE`
    )
    owner = await prisma.user.create({ data: { email: "owner@test.dev", name: "Owner", password: "x" } })
    other = await prisma.user.create({ data: { email: "other@test.dev", name: "Other", password: "x" } })
  })
  afterAll(() => prisma.$disconnect())

  beforeEach(async () => {
    sentSign.length = 0
    sentReview.length = 0
    currentUser = owner
    const doc = await prisma.document.create({
      data: { title: "NDA", type: "nda", status: "draft", content: "The parties agree.", userId: owner.id },
    })
    docId = doc.id
  })

  it("sends a link per signer, lets each sign once, records evidence, and marks the document signed", async () => {
    const res = await sendRequest(
      json({ signers: [{ name: "Alice", email: "Alice@Example.com" }, { name: "Bob", email: "bob@example.com" }], message: "pls" }),
      p({ id: docId })
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ sent: 2, failed: 0 })
    expect(sentSign.map((s) => s.to).sort()).toEqual(["alice@example.com", "bob@example.com"])
    expect(sentSign[0].link).toMatch(/^https:\/\/app\.test\/sign\//)

    const aliceToken = tokenOf(sentSign.find((s) => s.to === "alice@example.com").link)
    const view = await (await signGet(new Request("http://x"), p({ token: aliceToken }))).json()
    expect(view.party).toMatchObject({ name: "Alice", signed: false })
    expect(view.document).toEqual({ id: docId, title: "NDA", content: "The parties agree." })
    expect(view.consentText).toMatch(/electronically/)

    // No consent -> refused
    expect((await signPost(json({ ...sig, consent: false }), p({ token: aliceToken }))).status).toBe(400)

    const ok = await signPost(json(sig, { "x-forwarded-for": "203.0.113.7", "user-agent": "jest-ua" }), p({ token: aliceToken }))
    expect(ok.status).toBe(200)
    const row = await prisma.documentSignature.findFirstOrThrow({ where: { documentId: docId } })
    expect(row).toMatchObject({
      signerName: "Alice Signer",
      signerEmail: "alice@example.com",
      ipAddress: "203.0.113.7",
      userAgent: "jest-ua",
      contentHash: hashContent("The parties agree."),
      userId: null,
    })
    expect(row.consentText).toMatch(/electronically/)

    // Second attempt with the same link is refused and does not overwrite
    const again = await signPost(json({ ...sig, signerName: "Mallory" }), p({ token: aliceToken }))
    expect(again.status).toBe(409)
    expect(await prisma.documentSignature.count({ where: { documentId: docId } })).toBe(1)
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).status).toBe("draft")

    // Resend only emails the unsigned party
    await sendRequest(json({}), p({ id: docId }))
    expect(sentSign.slice(2).map((s) => s.to)).toEqual(["bob@example.com"])

    const bobToken = tokenOf(sentSign.at(-1).link)
    expect((await signPost(json({ ...sig, signerName: "Bob B" }), p({ token: bobToken }))).status).toBe(200)
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).status).toBe("signed")

    const status = await (await statusGet(new Request("http://x"), p({ id: docId }))).json()
    expect(status.allSigned).toBe(true)
    expect(status.status.map((s: any) => s.signed)).toEqual([true, true])
  })

  it("locks content and the signer list once anyone has signed", async () => {
    await sendRequest(json({ signers: [{ name: "Alice", email: "a@example.com" }] }), p({ id: docId }))
    const token = tokenOf(sentSign[0].link)
    await signPost(json(sig), p({ token }))

    const put = (body: unknown) => docPut(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }), p({ id: docId }))
    expect((await put({ content: "Changed after signing" })).status).toBe(409)
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).content).toBe("The parties agree.")

    const parties = await partiesPut(
      new Request("http://x", { method: "PUT", body: JSON.stringify({ parties: [{ name: "Z", email: "z@z.com", role: "x" }] }) }),
      p({ id: docId })
    )
    expect(parties.status).toBe(409)

    // Replacing the signer list keeps the signed party
    await sendRequest(json({ signers: [{ name: "Carol", email: "carol@example.com" }] }), p({ id: docId }))
    const names = (await prisma.documentParty.findMany({ where: { documentId: docId } })).map((x) => x.name).sort()
    expect(names).toEqual(["Alice", "Carol"])
  })

  it("keeps other users out of every owner route", async () => {
    await sendRequest(json({ signers: [{ name: "Alice", email: "a@example.com" }] }), p({ id: docId }))
    const party = await prisma.documentParty.findFirstOrThrow({ where: { documentId: docId } })
    currentUser = other
    expect((await sendRequest(json({}), p({ id: docId }))).status).toBe(404)
    expect((await statusGet(new Request("http://x"), p({ id: docId }))).status).toBe(404)
    expect((await ownerSign(json({ ...sig, partyId: party.id }), p({ id: docId }))).status).toBe(404)
    expect((await docGet(new Request("http://x"), p({ id: docId }))).status).toBe(404)
    expect((await reviewPost(json({ reviewers: ["r@example.com"] }), p({ id: docId }))).status).toBe(404)
    expect(
      (await partiesPut(new Request("http://x", { method: "PUT", body: JSON.stringify({ parties: [] }) }), p({ id: docId }))).status
    ).toBe(404)
    expect(await prisma.documentSignature.count({ where: { documentId: docId } })).toBe(0)
  })

  it("rejects links for a party of a different document", async () => {
    const otherDoc = await prisma.document.create({
      data: { title: "Other", type: "nda", status: "draft", content: "x", userId: owner.id },
    })
    await sendRequest(json({ signers: [{ name: "Alice", email: "a@example.com" }] }), p({ id: otherDoc.id }))
    const otherParty = await prisma.documentParty.findFirstOrThrow({ where: { documentId: otherDoc.id } })
    const res = await ownerSign(json({ ...sig, partyId: otherParty.id }), p({ id: docId }))
    expect(res.status).toBe(404)
  })

  it("reports partial email failures and refuses an all-failed send", async () => {
    const res = await sendRequest(
      json({ signers: [{ name: "A", email: "a@example.com" }, { name: "B", email: "bounce@example.com" }] }),
      p({ id: docId })
    )
    expect(await res.json()).toMatchObject({ sent: 1, failed: 1 })
    const bad = await sendRequest(json({ signers: [{ name: "B", email: "bounce@example.com" }] }), p({ id: docId }))
    expect(bad.status).toBe(502)
  })

  it("review: finds by token on Postgres, decides once, and moves document status", async () => {
    const res = await reviewPost(json({ reviewers: ["R1@example.com", "r2@example.com", "bounce@example.com"] }), p({ id: docId }))
    expect(await res.json()).toMatchObject({ sent: 2, failed: 1 })
    // The bounced reviewer is not left behind blocking "all approved"
    expect(await prisma.documentCollaborator.count({ where: { documentId: docId, role: "reviewer" } })).toBe(2)
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).status).toBe("needs_review")

    const [t1, t2] = sentReview.map((s) => s.link.split("/review/")[1])
    const view = await reviewGet(new Request("http://x"), p({ token: t1 }))
    expect(view.status).toBe(200)
    const body = await view.json()
    expect(body).toEqual({
      title: "NDA",
      type: "nda",
      description: null,
      content: "The parties agree.",
      review: { status: "pending", comments: null, reviewedAt: null },
    })

    expect((await approve(json({ comments: "fine" }), p({ token: t1 }))).status).toBe(200)
    expect((await reject(json({}), p({ token: t1 }))).status).toBe(409) // can't flip a decision
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).status).toBe("needs_review")

    expect((await approve(json({}), p({ token: t2 }))).status).toBe(200)
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).status).toBe("ready_for_signature")

    const after = await (await reviewGet(new Request("http://x"), p({ token: t1 }))).json()
    expect(after.review).toMatchObject({ status: "approved", comments: "fine" })
  })

  it("review: a rejection sets needs_revision; unknown and malformed tokens 404", async () => {
    await reviewPost(json({ reviewers: ["r@example.com"] }), p({ id: docId }))
    const t = sentReview[0].link.split("/review/")[1]
    expect((await reject(json({ comments: "fix clause 2" }), p({ token: t }))).status).toBe(200)
    expect((await prisma.document.findUniqueOrThrow({ where: { id: docId } })).status).toBe("needs_revision")
    expect((await reviewGet(new Request("http://x"), p({ token: "00000000-0000-0000-0000-000000000000" }))).status).toBe(404)
    expect((await reviewGet(new Request("http://x"), p({ token: "' OR 1=1 --" }))).status).toBe(404)
  })

  it("review: simultaneous approve and reject record exactly one decision", async () => {
    await reviewPost(json({ reviewers: ["r@example.com"] }), p({ id: docId }))
    const t = sentReview[0].link.split("/review/")[1]
    const results = await Promise.all([
      approve(json({ comments: "a" }), p({ token: t })),
      reject(json({ comments: "r" }), p({ token: t })),
      approve(json({ comments: "a2" }), p({ token: t })),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
  })

  it("signing: simultaneous submissions for one party record exactly one signature", async () => {
    await sendRequest(json({ signers: [{ name: "Alice", email: "a@example.com" }] }), p({ id: docId }))
    const token = tokenOf(sentSign[0].link)
    const results = await Promise.all([1, 2, 3].map((i) => signPost(json({ ...sig, signerName: `Name ${i}` }), p({ token }))))
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
    expect(await prisma.documentSignature.count({ where: { documentId: docId } })).toBe(1)
  })

  it("deleting a signed document soft-deletes it, keeps the signature, and kills its links", async () => {
    await sendRequest(json({ signers: [{ name: "Alice", email: "a@example.com" }, { name: "Bob", email: "b@example.com" }] }), p({ id: docId }))
    const [aTok, bTok] = sentSign.map((s) => tokenOf(s.link))
    await signPost(json(sig), p({ token: aTok }))
    await reviewPost(json({ reviewers: ["r@example.com"] }), p({ id: docId }))
    const rTok = sentReview[0].link.split("/review/")[1]

    currentUser = other
    expect((await docDelete(new Request("http://x"), p({ id: docId }))).status).toBe(404)
    currentUser = owner
    expect((await docDelete(new Request("http://x"), p({ id: docId }))).status).toBe(200)
    expect((await docDelete(new Request("http://x"), p({ id: docId }))).status).toBe(404)

    expect(await prisma.documentSignature.count({ where: { documentId: docId } })).toBe(1)
    expect((await docGet(new Request("http://x"), p({ id: docId }))).status).toBe(404)
    expect((await signGet(new Request("http://x"), p({ token: bTok }))).status).toBe(404)
    expect((await signPost(json(sig), p({ token: bTok }))).status).toBe(404)
    expect((await reviewGet(new Request("http://x"), p({ token: rTok }))).status).toBe(404)
  })

  it("review: validates reviewer emails and caps the count", async () => {
    expect((await reviewPost(json({ reviewers: ["not-an-email"] }), p({ id: docId }))).status).toBe(400)
    const many = Array.from({ length: 11 }, (_, i) => `r${i}@example.com`)
    expect((await reviewPost(json({ reviewers: many }), p({ id: docId }))).status).toBe(400)
    expect(sentReview).toHaveLength(0)
  })
})
