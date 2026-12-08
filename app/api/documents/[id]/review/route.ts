import { NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { isValidEmail } from "@/lib/signing"
import { sendReviewRequestEmail } from "@/lib/email"

const MAX_REVIEWERS = 10

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await req.json().catch(() => ({}))
    const raw: unknown[] = Array.isArray(body?.reviewers) ? body.reviewers : []
    const reviewers = Array.from(new Set(raw.map((r) => String(r ?? "").trim().toLowerCase()).filter(Boolean)))
    if (reviewers.length === 0) {
      return NextResponse.json({ error: "At least one reviewer email is required" }, { status: 400 })
    }
    if (reviewers.length > MAX_REVIEWERS) {
      return NextResponse.json({ error: `At most ${MAX_REVIEWERS} reviewers per request` }, { status: 400 })
    }
    const invalid = reviewers.filter((r) => !isValidEmail(r))
    if (invalid.length) {
      return NextResponse.json({ error: `Invalid email: ${invalid.join(", ")}` }, { status: 400 })
    }

    const document = await prisma.document.findFirst({
      where: { id: params.id, userId: session.user.id, deletedAt: null },
      select: { id: true, title: true, type: true, description: true },
    })
    if (!document) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 })
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/$/, "")
    const senderName = session.user.name || session.user.email || "A Legal Law Docs user"
    const results: { email: string; sent: boolean; error?: string }[] = []

    for (const email of reviewers) {
      const reviewToken = randomUUID()
      const collaborator = await prisma.documentCollaborator.create({
        data: {
          documentId: document.id,
          userId: session.user.id,
          role: "reviewer",
          metadata: { reviewToken, reviewerEmail: email, status: "pending" },
        },
      })
      try {
        await sendReviewRequestEmail({
          to: email,
          senderName,
          documentTitle: document.title,
          documentType: document.type,
          description: document.description ?? undefined,
          link: `${appUrl}/review/${reviewToken}`,
        })
        results.push({ email, sent: true })
      } catch (err) {
        // Don't leave a reviewer that never got a link blocking "all approved".
        await prisma.documentCollaborator.delete({ where: { id: collaborator.id } }).catch(() => {})
        console.error("[Document Review] email failed:", err)
        results.push({ email, sent: false, error: "Email could not be sent" })
      }
    }

    const sent = results.filter((r) => r.sent).length
    if (sent === 0) {
      return NextResponse.json({ error: "No review emails could be sent", results }, { status: 502 })
    }
    await prisma.document.update({ where: { id: document.id }, data: { status: "needs_review" } })
    return NextResponse.json({ sent, failed: results.length - sent, results })
  } catch (error) {
    console.error("[Document Review] Error:", error)
    return NextResponse.json({ error: "Failed to send review requests" }, { status: 500 })
  }
}
