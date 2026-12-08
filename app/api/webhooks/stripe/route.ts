import { NextResponse } from "next/server"
import type Stripe from "stripe"
import { getStripe, webhookSecretProblem } from "@/lib/stripe"
import { handleStripeEvent } from "@/lib/stripe-subscriptions"

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  const problem = webhookSecretProblem(secret)
  if (problem) {
    // 500 (not 400) so Stripe keeps retrying and the failures are visible in the
    // Stripe dashboard until the secret is configured.
    console.error(`[Stripe webhook] Misconfigured: ${problem}`)
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 })
  }

  const signature = request.headers.get("stripe-signature")
  if (!signature) {
    return NextResponse.json({ error: "No signature found" }, { status: 400 })
  }

  const body = await request.text()
  const stripe = getStripe()

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret as string)
  } catch (err) {
    console.error("[Stripe webhook] Signature verification failed:", err instanceof Error ? err.message : err)
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  try {
    const result = await handleStripeEvent(stripe, event)
    if (result) console.log("[Stripe webhook]", event.type, event.id, result)
    return NextResponse.json({ received: true })
  } catch (error) {
    console.error("[Stripe webhook] Handler failed:", event.type, event.id, error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 })
  }
}
