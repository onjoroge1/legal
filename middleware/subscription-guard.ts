import { prisma } from "@/lib/prisma"

export const FREE_DOCUMENT_LIMIT = 1
const PAID_TIERS = new Set(["standard", "premium"])
// Stripe subscription statuses that should keep paid access.
const PAID_ACTIVE_STATUSES = new Set(["active", "trialing"])

export interface AccessUser {
  isAdmin: boolean
  subscriptionTier: string
  subscriptionStatus: string
  documentCount: number
}

export interface AccessResult {
  allowed: boolean
  message?: string
  redirectTo?: string
}

/**
 * Pure access decision. A user only gets paid (unlimited) access when they are on a
 * paid tier AND that subscription is currently active. Everyone else — free users,
 * and paid-tier users whose subscription is inactive/past_due/canceled/incomplete —
 * is held to the free document limit.
 */
export function decideAccess(user: AccessUser): AccessResult {
  if (user.isAdmin) return { allowed: true }

  const hasActivePaidPlan =
    PAID_TIERS.has(user.subscriptionTier) && PAID_ACTIVE_STATUSES.has(user.subscriptionStatus)
  if (hasActivePaidPlan) return { allowed: true }

  if (user.documentCount >= FREE_DOCUMENT_LIMIT) {
    return {
      allowed: false,
      message: PAID_TIERS.has(user.subscriptionTier)
        ? "Your subscription is not active. Please complete or update your payment to create more documents."
        : "Free plan limit reached. Please upgrade to create more documents.",
      redirectTo: "/dashboard/billing",
    }
  }
  return { allowed: true }
}

export async function checkSubscriptionAccess(userId: string): Promise<AccessResult> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        isAdmin: true,
        subscriptionTier: true,
        subscriptionStatus: true,
        _count: { select: { documents: true } },
      },
    })

    if (!user) {
      return { allowed: false, message: "User not found" }
    }

    return decideAccess({
      isAdmin: user.isAdmin,
      subscriptionTier: user.subscriptionTier,
      subscriptionStatus: user.subscriptionStatus,
      documentCount: user._count.documents,
    })
  } catch (error) {
    console.error("Error checking subscription access:", error)
    return { allowed: false, message: "Error checking subscription access" }
  }
}
