import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { CONSENT_TEXT, SigningError, recordSignature, verifySigningToken } from "@/lib/signing"

function tokenError(reason: "expired" | "invalid") {
  return NextResponse.json(
    { error: reason === "expired" ? "This signing link has expired. Ask the sender for a new one." : "This signing link is not valid." },
    { status: 401 }
  )
}

/** Public: what the signer sees. Only this party's own details and the document text. */
export async function GET(_request: Request, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params
  try {
    const t = verifySigningToken(token)
    if (!t.ok) return tokenError(t.reason)

    const party = await prisma.documentParty.findFirst({
      where: { id: t.partyId, documentId: t.documentId },
      include: {
        document: { select: { id: true, title: true, content: true, deletedAt: true } },
        signatures: { select: { signedAt: true, signerName: true }, take: 1 },
      },
    })
    if (!party?.document || party.document.deletedAt) {
      return NextResponse.json({ error: "This document is no longer available." }, { status: 404 })
    }

    return NextResponse.json({
      document: { id: party.document.id, title: party.document.title, content: party.document.content },
      party: {
        id: party.id,
        name: party.name,
        type: party.type,
        signed: party.signatures.length > 0,
        signedAt: party.signatures[0]?.signedAt ?? null,
        signedAs: party.signatures[0]?.signerName ?? null,
      },
      consentText: CONSENT_TEXT,
    })
  } catch (error) {
    console.error("[Sign API] GET error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Signing is temporarily unavailable." }, { status: 500 })
  }
}

/** Public: record this party's signature. Body: { signature, signerName, consent: true }. */
export async function POST(request: Request, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params
  try {
    const t = verifySigningToken(token)
    if (!t.ok) return tokenError(t.reason)

    const input = await request.json().catch(() => ({}))
    const sig = await recordSignature({ documentId: t.documentId, partyId: t.partyId, input, req: request })
    return NextResponse.json({ signed: true, signedAt: sig.signedAt })
  } catch (error) {
    if (error instanceof SigningError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[Sign API] POST error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Failed to save signature" }, { status: 500 })
  }
}
