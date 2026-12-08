import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { sendPasswordResetEmail } from "@/lib/email"
import { createResetToken } from "@/lib/password-reset"

// Same response whether or not the account exists (or the email fails), so this
// endpoint can't be used to discover which emails have accounts.
const GENERIC = { message: "If an account exists, you will receive a password reset link" }

export async function POST(req: Request) {
  try {
    const { email } = await req.json()

    if (!email || typeof email !== "string") {
      return NextResponse.json({ message: "Email is required" }, { status: 400 })
    }

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user) {
      return NextResponse.json(GENERIC, { status: 200 })
    }

    const { token, tokenHash, expiry } = createResetToken()

    // Store only the hash; issuing a new link invalidates any earlier one.
    await prisma.user.update({
      where: { id: user.id },
      data: { resetToken: tokenHash, resetTokenExpiry: expiry },
    })

    try {
      await sendPasswordResetEmail({ to: email, name: user.name, resetToken: token })
    } catch (emailError) {
      console.error("[ForgotPassword] Failed to send reset email:", emailError instanceof Error ? emailError.message : emailError)
    }

    return NextResponse.json(GENERIC, { status: 200 })
  } catch (error) {
    console.error("[ForgotPassword] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ message: "Internal server error" }, { status: 500 })
  }
}
