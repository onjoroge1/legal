import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { partiesWithStatus } from "@/lib/signing"

/** Owner-only signature status. Previously any logged-in user could read any document's signers. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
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

    const status = (await partiesWithStatus(document.id)).map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      type: p.type,
      signed: p.signed,
      signedAt: p.signedAt,
    }))

    return NextResponse.json({
      documentId: document.id,
      documentTitle: document.title,
      status,
      allSigned: status.length > 0 && status.every((p) => p.signed),
    })
  } catch (error) {
    console.error("[Signature Status] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Failed to fetch signature status" }, { status: 500 })
  }
}
