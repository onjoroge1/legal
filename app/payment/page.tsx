"use client"

import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { paidTier } from "@/lib/checkout-paths"

type State =
  | { kind: "redirecting" }
  | { kind: "invalid-tier" }
  | { kind: "already-subscribed"; message: string }
  | { kind: "error"; message: string }

/**
 * /payment?tier=standard|premium
 *
 * Hands the signed-in user off to Stripe Checkout through the same endpoint the billing
 * page uses, so there is one payment path: Stripe hosts the card form and shows the real
 * price, and access is granted only by the webhook / verify-session check afterwards.
 * (The previous page called a /api/payment/create-intent route that never existed.)
 * Logged-out visitors never reach this page: middleware sends them to /login and back.
 */
function PaymentContent() {
  const searchParams = useSearchParams()
  const tier = paidTier(searchParams.get("tier"))
  const [state, setState] = useState<State>(tier ? { kind: "redirecting" } : { kind: "invalid-tier" })
  const started = useRef(false)

  const startCheckout = useCallback(async () => {
    if (!tier) return
    setState({ kind: "redirecting" })
    try {
      const res = await fetch("/api/payment/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409) {
        setState({ kind: "already-subscribed", message: data.error || "You already have a subscription." })
        return
      }
      if (!res.ok || typeof data.url !== "string") {
        setState({ kind: "error", message: data.error || "We couldn't start checkout." })
        return
      }
      window.location.assign(data.url)
    } catch {
      setState({ kind: "error", message: "We couldn't reach the server. Check your connection and try again." })
    }
  }, [tier])

  useEffect(() => {
    // Guard against React strict-mode double effects creating two Checkout sessions.
    if (started.current) return
    started.current = true
    startCheckout()
  }, [startCheckout])

  const planName = tier === "premium" ? "Premium" : tier === "standard" ? "Standard" : null

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        {state.kind === "redirecting" && (
          <>
            <CardHeader>
              <CardTitle>Starting checkout</CardTitle>
              <CardDescription>Taking you to our secure payment page for the {planName} plan…</CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center py-6" data-testid="payment-redirecting">
              <Loader2 className="h-8 w-8 animate-spin" />
            </CardContent>
            <CardFooter className="text-xs text-muted-foreground">
              Payments are processed by Stripe. You&apos;ll see the exact price before you pay.
            </CardFooter>
          </>
        )}

        {state.kind === "invalid-tier" && (
          <>
            <CardHeader>
              <CardTitle>Choose a plan</CardTitle>
              <CardDescription>That link doesn&apos;t name a plan we offer.</CardDescription>
            </CardHeader>
            <CardFooter className="flex gap-2" data-testid="payment-invalid">
              <Button asChild>
                <Link href="/#pricing">See plans</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/dashboard/billing">Billing</Link>
              </Button>
            </CardFooter>
          </>
        )}

        {state.kind === "already-subscribed" && (
          <>
            <CardHeader>
              <CardTitle>You&apos;re already subscribed</CardTitle>
              <CardDescription data-testid="payment-already">{state.message}</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button asChild>
                <Link href="/dashboard/billing">Go to billing</Link>
              </Button>
            </CardFooter>
          </>
        )}

        {state.kind === "error" && (
          <>
            <CardHeader>
              <CardTitle>Checkout didn&apos;t start</CardTitle>
              <CardDescription data-testid="payment-error">{state.message}</CardDescription>
            </CardHeader>
            <CardFooter className="flex gap-2">
              <Button onClick={startCheckout}>Try again</Button>
              <Button asChild variant="outline">
                <Link href="/dashboard">Continue on the free plan</Link>
              </Button>
            </CardFooter>
          </>
        )}
      </Card>
    </div>
  )
}

export default function PaymentPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <PaymentContent />
    </Suspense>
  )
}
