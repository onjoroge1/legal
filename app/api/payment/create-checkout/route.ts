import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getStripe } from "@/lib/stripe"
import { paidTier } from "@/lib/checkout-paths"

// Read per request so a missing variable is reported, not baked in at build time.
const priceFor = (tier: "standard" | "premium") =>
  tier === "premium" ? process.env.STRIPE_PREMIUM_PRICE_ID : process.env.STRIPE_STANDARD_PRICE_ID

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email || !session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const tier = paidTier(body?.tier)
    if (!tier) {
      return NextResponse.json({ error: "Invalid subscription tier" }, { status: 400 })
    }

    // Get user's Stripe customer ID
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { stripeCustomerId: true, subscriptionTier: true, subscriptionStatus: true },
    })

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    // Don't let someone who is already paying start a second, parallel subscription.
    if (
      user.subscriptionTier !== "free" &&
      ["active", "trialing", "past_due"].includes(user.subscriptionStatus)
    ) {
      return NextResponse.json(
        { error: "You already have a subscription. Manage it from the billing page." },
        { status: 409 }
      )
    }

    const price = priceFor(tier)
    if (!price) {
      console.error(`[create-checkout] No Stripe price configured for tier "${tier}"`)
      return NextResponse.json(
        { error: "Checkout isn't available right now. Please try again later or contact support." },
        { status: 503 }
      )
    }

    const stripe = getStripe()

    // Create or get Stripe customer
    let customerId = user.stripeCustomerId
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: session.user.email,
        metadata: {
          userId: session.user.id,
        },
      })
      customerId = customer.id

      // Update user with Stripe customer ID
      await prisma.user.update({
        where: { email: session.user.email },
        data: { stripeCustomerId: customerId },
      })
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "")

    // Create checkout session
    const checkoutSession = await stripe.checkout.sessions.create({
      customer: customerId,
      line_items: [
        {
          price,
          quantity: 1,
        },
      ],
      mode: "subscription",
      // {CHECKOUT_SESSION_ID} is filled in by Stripe; the billing page uses it to confirm
      // the payment directly with Stripe, so access doesn't depend on webhook timing.
      success_url: `${appUrl}/dashboard/billing?success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/dashboard/billing?canceled=true`,
      client_reference_id: session.user.id,
      metadata: {
        userId: session.user.id,
        tier,
      },
      subscription_data: {
        metadata: { userId: session.user.id },
      },
    })

    return NextResponse.json({ url: checkoutSession.url })
  } catch (error) {
    console.error("Error creating checkout session:", error)
    return NextResponse.json(
      { error: "Failed to create checkout session" },
      { status: 500 }
    )
  }
} 