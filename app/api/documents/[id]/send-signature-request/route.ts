import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { sendSignatureRequestEmail } from "@/lib/email"
import { MAX_SIGNERS, SIGNING_LINK_DAYS, createSigningToken, isValidEmail } from "@/lib/signing"

interface SignerInput {
  name?: unknown
  email?: unknown
  role?: unknown
}

/**
 * Owner-only. Optionally replaces the document's signer list (body.signers), then emails a
 * personal signing link to every party who hasn't signed yet.
 *
 * Parties who have already signed are never deleted or renamed, so their signatures and
 * any links already sent stay valid.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }

    const document = await prisma.document.findFirst({
      where: { id, userId: session.user.id, deletedAt: null },
      select: { id: true, title: true },
    })
    if (!document) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))
    const message = typeof body?.message === "string" ? body.message.slice(0, 2000) : undefined

    if (body?.signers !== undefined) {
      const problem = await syncSigners(document.id, body.signers)
      if (problem) return NextResponse.json({ error: problem }, { status: 400 })
    }

    const parties = await prisma.documentParty.findMany({
      where: { documentId: document.id },
      include: { _count: { select: { signatures: true } } },
      orderBy: { createdAt: "asc" },
    })
    const pending = parties.filter((p) => p._count.signatures === 0)
    const missingEmail = pending.filter((p) => !isValidEmail(p.email))
    if (pending.length === 0) {
      return NextResponse.json({ error: "Everyone has already signed." }, { status: 400 })
    }
    if (missingEmail.length > 0) {
      return NextResponse.json(
        { error: `Add a valid email for: ${missingEmail.map((p) => p.name).join(", ")}` },
        { status: 400 }
      )
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "")
    const senderName = session.user.name || session.user.email || "Someone"
    const results = await Promise.all(
      pending.map(async (party) => {
        try {
          const link = `${appUrl}/sign/${createSigningToken(document.id, party.id)}`
          await sendSignatureRequestEmail({
            to: party.email as string,
            signerName: party.name,
            senderName,
            documentTitle: document.title,
            link,
            message,
            expiresInDays: SIGNING_LINK_DAYS,
          })
          return { partyId: party.id, email: party.email, sent: true }
        } catch (e) {
          console.error("[Send Signature Request] Failed for party", party.id, e instanceof Error ? e.message : e)
          return { partyId: party.id, email: party.email, sent: false }
        }
      })
    )

    const sent = results.filter((r) => r.sent).length
    return NextResponse.json(
      {
        ...(sent === 0 ? { error: "No signing emails could be sent. Check the addresses and try again." } : {}),
        sent,
        failed: results.length - sent,
        results,
      },
      { status: sent === 0 ? 502 : 200 }
    )
  } catch (error) {
    console.error("[Send Signature Request] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Failed to send signature requests" }, { status: 500 })
  }
}

/** Make the document's unsigned parties match `signers` (matched by email). */
async function syncSigners(documentId: string, raw: unknown): Promise<string | null> {
  if (!Array.isArray(raw) || raw.length === 0) return "Add at least one signer."
  if (raw.length > MAX_SIGNERS) return `At most ${MAX_SIGNERS} signers per document.`

  const signers = (raw as SignerInput[]).map((s) => ({
    name: typeof s.name === "string" ? s.name.trim().slice(0, 200) : "",
    email: typeof s.email === "string" ? s.email.trim().toLowerCase() : "",
    role: typeof s.role === "string" && s.role.trim() ? s.role.trim().slice(0, 100) : "Signer",
  }))
  if (signers.some((s) => !s.name)) return "Every signer needs a name."
  const bad = signers.find((s) => !isValidEmail(s.email))
  if (bad) return `Invalid email address: ${bad.email || "(empty)"}`
  if (new Set(signers.map((s) => s.email)).size !== signers.length) return "Each signer needs a different email address."

  const existing = await prisma.documentParty.findMany({
    where: { documentId },
    include: { _count: { select: { signatures: true } } },
  })
  const byEmail = new Map(existing.map((p) => [(p.email ?? "").toLowerCase(), p]))

  await prisma.$transaction(async (tx) => {
    for (const s of signers) {
      const match = byEmail.get(s.email)
      if (!match) {
        await tx.documentParty.create({ data: { documentId, name: s.name, email: s.email, type: s.role } })
      } else if (match._count.signatures === 0) {
        await tx.documentParty.update({ where: { id: match.id }, data: { name: s.name, type: s.role } })
      }
    }
    const keep = new Set(signers.map((s) => s.email))
    const removable = existing.filter((p) => p._count.signatures === 0 && !keep.has((p.email ?? "").toLowerCase()))
    if (removable.length) {
      await tx.documentParty.deleteMany({ where: { id: { in: removable.map((p) => p.id) } } })
    }
  })
  return null
}
