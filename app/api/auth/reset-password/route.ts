import { NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { hashResetToken, isWellFormedResetToken, passwordProblem } from "@/lib/password-reset"

const INVALID = { error: "This reset link is invalid or has expired. Please request a new one." }

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    const token = body?.token
    const password = body?.password

    if (!isWellFormedResetToken(token)) {
      return NextResponse.json(INVALID, { status: 400 })
    }
    const problem = passwordProblem(password)
    if (problem) {
      return NextResponse.json({ error: problem }, { status: 400 })
    }

    const passwordHash = await hash(password, 12)

    // One atomic conditional update: matches only an unexpired token and clears it in the
    // same statement, so a link works exactly once even if submitted twice at the same time.
    const result = await prisma.user.updateMany({
      where: { resetToken: hashResetToken(token), resetTokenExpiry: { gt: new Date() } },
      data: {
        password: passwordHash,
        resetToken: null,
        resetTokenExpiry: null,
        lastPasswordChange: new Date(),
      },
    })

    if (result.count !== 1) {
      return NextResponse.json(INVALID, { status: 400 })
    }
    return NextResponse.json({ message: "Password updated" })
  } catch (error) {
    console.error("[ResetPassword] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
