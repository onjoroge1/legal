import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getStripe } from "@/lib/stripe"

/**
 * Opens Stripe's hosted Customer Portal for the signed-in user, where they can cancel,
 * change plan, update their card and download invoices. Changes made there reach our
 * database through the subscription webhook (customer.subscription.updated/deleted).
 */
export async function POST() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { stripeCustomerId: true },
    })
    if (!user?.stripeCustomerId) {
      return NextResponse.json({ error: "You don't have a billing account yet." }, { status: 400 })
    }

    const portal = await getStripe().billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/billing`,
    })
    return NextResponse.json({ url: portal.url })
  } catch (error) {
    // Most common cause: the Customer Portal has not been configured/saved in the
    // Stripe dashboard for this mode (test vs live).
    console.error("[Billing portal] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: "Billing management is temporarily unavailable. Please contact support." },
      { status: 503 }
    )
  }
}
