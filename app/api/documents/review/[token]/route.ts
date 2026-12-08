import { NextResponse } from "next/server"
import { findReviewByToken } from "@/lib/review"

export async function GET(_req: Request, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params
  try {
    const review = await findReviewByToken(token)
    if (!review) {
      return NextResponse.json({ error: "Review not found" }, { status: 404 })
    }
    // Only what the reviewer needs: never the owner's id, user record or other metadata.
    const { title, type, description, content } = review.document
    return NextResponse.json({
      title,
      type,
      description,
      content,
      review: { status: review.status, comments: review.metadata.comments ?? null, reviewedAt: review.metadata.reviewedAt ?? null },
    })
  } catch (error) {
    console.error("[Document Review] Error:", error)
    return NextResponse.json({ error: "Failed to fetch document" }, { status: 500 })
  }
}
