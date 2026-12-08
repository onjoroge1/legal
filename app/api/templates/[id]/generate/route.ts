import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { checkSubscriptionAccess } from "@/middleware/subscription-guard"
import { extractPlaceholders, fillTemplate } from "@/lib/template-placeholders"

const ALLOWED_STATUSES = new Set(["draft", "completed"])
const MAX_VALUE_LENGTH = 10_000

/**
 * Fill a template with the customer's answers and save it as a Document.
 * The template content is always read from the database (never trusted from the client),
 * and only keys that are real placeholders in that template are used.
 */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { id } = await context.params
    const body = await req.json().catch(() => null)
    const values = body?.values
    const status = body?.status ?? "completed"

    if (!values || typeof values !== "object" || Array.isArray(values)) {
      return NextResponse.json({ error: "values must be an object" }, { status: 400 })
    }
    if (!ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 })
    }

    const template = await prisma.documentTemplate.findFirst({
      where: { OR: [{ id }, { code: id }], deletedAt: null },
      include: { category: true },
    })
    if (!template) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 })
    }
    if (!template.content || !template.content.trim()) {
      return NextResponse.json(
        { error: "This template is not available yet." },
        { status: 422 }
      )
    }

    const access = await checkSubscriptionAccess(session.user.id)
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.message, redirectTo: access.redirectTo },
        { status: 403 }
      )
    }

    // Keep only answers for placeholders that exist in this template.
    const placeholderKeys = new Set(extractPlaceholders(template.content).map((p) => p.key))
    const cleanValues: Record<string, string> = {}
    for (const [key, raw] of Object.entries(values as Record<string, unknown>)) {
      if (!placeholderKeys.has(key) || raw === null || raw === undefined) continue
      cleanValues[key] = String(raw).slice(0, MAX_VALUE_LENGTH)
    }

    const { content, unfilled } = fillTemplate(template.content, cleanValues)

    const document = await prisma.document.create({
      data: {
        title: template.name,
        type: template.type,
        content,
        status,
        userId: session.user.id,
        templateId: template.id,
        category: template.category?.name ?? null,
        description: template.description,
        metadata: {
          source: "template",
          templateVersion: template.version,
          values: cleanValues,
          unfilledFields: unfilled,
        },
      },
    })

    return NextResponse.json({ id: document.id, status: document.status, unfilled })
  } catch (error) {
    console.error("[Template Generate] Error:", error instanceof Error ? error.message : error)
    return NextResponse.json({ error: "Failed to generate document" }, { status: 500 })
  }
}
