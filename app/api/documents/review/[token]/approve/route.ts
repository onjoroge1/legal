import { NextResponse } from "next/server"
import { decideReview } from "@/lib/review"

export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params
  try {
    const body = await req.json().catch(() => ({}))
    const result = await decideReview(token, "approved", body?.comments)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }
    return NextResponse.json({ message: "Review recorded", status: "approved" })
  } catch (error) {
    console.error("[Document Review] Error:", error)
    return NextResponse.json({ error: "Failed to record review" }, { status: 500 })
  }
}
