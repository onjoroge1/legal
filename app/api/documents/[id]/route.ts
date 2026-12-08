import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { documentHasSignatures, partiesWithStatus } from "@/lib/signing"

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    console.log("[Document API] GET request received for document ID:", params.id)
    console.log("[Document API] Request URL:", req.url)
    console.log("[Document API] Request method:", req.method)
    
    const session = await getServerSession(authOptions)
    console.log("[Document API] Session:", session ? "Found" : "Not found")
    
    if (!session?.user?.email) {
      console.log("[Document API] No session found, returning 401")
      return NextResponse.json(
        { error: "You must be signed in to view this document" },
        { status: 401 }
      )
    }

    console.log("[Document API] Session found for user:", session.user.email)
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    })

    if (!user) {
      console.log("[Document API] User not found in database")
      return NextResponse.json(
        { error: "User not found in database" },
        { status: 404 }
      )
    }

    console.log("[Document API] Fetching document for user:", user.id)
    const document = await prisma.document.findFirst({
      where: {
        id: params.id,
        userId: user.id,
        deletedAt: null,
      },
      include: {
        parties: true,
      },
    })

    if (!document) {
      console.log("[Document API] Document not found")
      return NextResponse.json(
        { error: "Document not found" },
        { status: 404 }
      )
    }

    // Parties with their signed state (the sign page shows "Signed"/"Pending" per party).
    return NextResponse.json({ ...document, parties: await partiesWithStatus(document.id) })
  } catch (error) {
    console.error("[Document API] Error processing request:", error)
    return NextResponse.json(
      { error: "An error occurred while fetching the document" },
      { status: 500 }
    )
  }
}

export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    })

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    const body = await req.json()
    const { title, type, description, state, content } = body

    // Once anyone has signed, the text they signed must not change.
    if (content !== undefined) {
      const current = await prisma.document.findFirst({
        where: { id: params.id, userId: user.id },
        select: { content: true },
      })
      if (current && current.content !== content && (await documentHasSignatures(params.id))) {
        return NextResponse.json(
          { error: "This document has been signed, so its text can no longer be changed." },
          { status: 409 }
        )
      }
    }

    const document = await prisma.document.update({
      where: {
        id: params.id,
        userId: user.id,
        deletedAt: null,
      },
      data: {
        title,
        type,
        description,
        state,
        content,
      },
      include: {
        parties: true,
      },
    })

    return NextResponse.json(document)
  } catch (error) {
    console.error("Error updating document:", error)
    return NextResponse.json(
      { error: "Failed to update document" },
      { status: 500 }
    )
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    })

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    // Soft delete: hides the document everywhere and disables its signing/review links, but
    // keeps signature records (evidence of who signed what). A hard delete also failed
    // outright for any document that had signers, reviewers or signatures attached.
    const deleted = await prisma.document.updateMany({
      where: { id: params.id, userId: user.id, deletedAt: null },
      data: { deletedAt: new Date() },
    })
    if (deleted.count === 0) {
      return NextResponse.json({ error: "Document not found" }, { status: 404 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Error deleting document:", error)
    return NextResponse.json(
      { error: "Failed to delete document" },
      { status: 500 }
    )
  }
} 