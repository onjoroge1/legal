import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { SigningError, recordSignature } from "@/lib/signing"

/**
 * The document owner signs as one of the document's parties (e.g. themselves).
 * Previously any logged-in user could sign as any party on any document.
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
      select: { id: true },
    })
    if (!document) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))
    if (typeof body?.partyId !== "string") {
      return NextResponse.json({ error: "partyId is required" }, { status: 400 })
    }

    const sig = await recordSignature({
      documentId: document.id,
      partyId: body.partyId,
      input: body,
      req: request,
      userId: session.user.id,
    })
    return NextResponse.json({ signed: true, signedAt: sig.signedAt })
  } catch (error) {
    if (error instanceof SigningError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error("[Document Sign] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Failed to save signature" }, { status: 500 })
  }
}
