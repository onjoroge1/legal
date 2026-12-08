import { prisma } from "@/lib/prisma"

export type ReviewStatus = "pending" | "approved" | "rejected"

export interface ReviewMetadata {
  reviewToken: string
  reviewerEmail?: string
  status?: ReviewStatus
  comments?: string
  reviewedAt?: string
}

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Find a reviewer record by its token. Uses Prisma's JSON path filter, which works on
 * Postgres; the old code used SQLite's json_extract and failed on every request.
 */
export async function findReviewByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null
  const collaborator = await prisma.documentCollaborator.findFirst({
    where: { role: "reviewer", metadata: { path: ["reviewToken"], equals: token } },
    include: { document: { select: { id: true, title: true, type: true, description: true, content: true, deletedAt: true } } },
  })
  if (!collaborator || collaborator.document.deletedAt) return null
  const metadata = (collaborator.metadata ?? {}) as unknown as ReviewMetadata
  return { collaborator, document: collaborator.document, metadata, status: (metadata.status ?? "pending") as ReviewStatus }
}

/**
 * Record a reviewer's decision once. The conditional update (matching the token AND a
 * still-pending status) makes a second or concurrent decision a no-op.
 */
export async function decideReview(token: string, decision: "approved" | "rejected", comments: unknown) {
  const review = await findReviewByToken(token)
  if (!review) return { ok: false as const, status: 404, error: "Review not found" }
  if (review.status !== "pending") {
    return { ok: false as const, status: 409, error: `This review was already ${review.status}.` }
  }

  const metadata: ReviewMetadata = {
    ...review.metadata,
    status: decision,
    comments: typeof comments === "string" ? comments.slice(0, 5000) : undefined,
    reviewedAt: new Date().toISOString(),
  }
  const updated = await prisma.documentCollaborator.updateMany({
    where: {
      id: review.collaborator.id,
      metadata: { path: ["status"], equals: "pending" },
    },
    data: { metadata: metadata as object },
  })
  if (updated.count !== 1) {
    return { ok: false as const, status: 409, error: "This review was already decided." }
  }

  const documentId = review.document.id
  if (decision === "rejected") {
    await prisma.document.update({ where: { id: documentId }, data: { status: "needs_revision" } })
  } else {
    const reviewers = await prisma.documentCollaborator.findMany({
      where: { documentId, role: "reviewer" },
      select: { metadata: true },
    })
    const allApproved = reviewers.every((r) => (r.metadata as unknown as ReviewMetadata | null)?.status === "approved")
    if (allApproved) {
      await prisma.document.update({ where: { id: documentId }, data: { status: "ready_for_signature" } })
    }
  }
  return { ok: true as const }
}
