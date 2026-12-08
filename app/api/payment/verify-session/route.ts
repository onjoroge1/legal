import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getStripe } from "@/lib/stripe"
import { syncSubscription } from "@/lib/stripe-subscriptions"

/**
 * Called by the billing page when Stripe Checkout redirects back. Confirms the checkout
 * directly with Stripe and syncs the subscription, so a paying customer gets access
 * immediately even if the webhook is late or misconfigured. The webhook remains the
 * source of truth for later changes (renewals, failed payments, cancellations).
 */
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    const sessionId = body?.sessionId
    if (typeof sessionId !== "string" || !sessionId.startsWith("cs_")) {
      return NextResponse.json({ error: "Invalid session id" }, { status: 400 })
    }

    const stripe = getStripe()
    const checkout = await stripe.checkout.sessions.retrieve(sessionId)

    // The checkout must belong to the signed-in user.
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, stripeCustomerId: true },
    })
    const checkoutCustomer =
      typeof checkout.customer === "string" ? checkout.customer : checkout.customer?.id ?? null
    const belongsToUser =
      !!user &&
      (checkout.client_reference_id === user.id ||
        checkout.metadata?.userId === user.id ||
        (!!user.stripeCustomerId && checkoutCustomer === user.stripeCustomerId))
    if (!belongsToUser) {
      return NextResponse.json({ error: "Checkout session not found" }, { status: 404 })
    }

    if (checkout.status !== "complete" || checkout.mode !== "subscription" || !checkout.subscription) {
      return NextResponse.json({ confirmed: false, status: checkout.status })
    }

    const subId = typeof checkout.subscription === "string" ? checkout.subscription : checkout.subscription.id
    const result = await syncSubscription(stripe, subId, user!.id)
    return NextResponse.json({
      confirmed: result.status === "active" || result.status === "trialing",
      tier: result.tier,
      status: result.status,
    })
  } catch (error) {
    console.error("[Verify session] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Could not verify payment" }, { status: 500 })
  }
}
