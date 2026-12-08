import { createHash } from "crypto"
import jwt from "jsonwebtoken"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"

export const SIGNING_LINK_DAYS = 14
export const MAX_SIGNERS = 10
const MAX_SIGNATURE_CHARS = 300_000 // a drawn signature PNG data URL is typically well under this
const MAX_NAME_CHARS = 200

import { CONSENT_TEXT } from "@/lib/signing-consent"
export { CONSENT_TEXT }

/**
 * Secret for signing links. Deliberately no hard-coded fallback: the old code fell back
 * to "your-secret-key", which let anyone forge a link and read any document.
 */
function signingSecret(): string {
  const s = process.env.JWT_SECRET
  if (!s || s.length < 16 || s === "your-secret-key") {
    throw new Error("JWT_SECRET is not set (or too short); signing links are disabled")
  }
  return s
}

export function createSigningToken(documentId: string, partyId: string, days = SIGNING_LINK_DAYS): string {
  return jwt.sign({ purpose: "sign", documentId, partyId }, signingSecret(), {
    algorithm: "HS256",
    expiresIn: `${days}d`,
  })
}

export type TokenResult =
  | { ok: true; documentId: string; partyId: string }
  | { ok: false; reason: "expired" | "invalid" }

export function verifySigningToken(token: string): TokenResult {
  try {
    const p = jwt.verify(token, signingSecret(), { algorithms: ["HS256"] }) as jwt.JwtPayload
    if (p.purpose !== "sign" || typeof p.documentId !== "string" || typeof p.partyId !== "string") {
      return { ok: false, reason: "invalid" }
    }
    return { ok: true, documentId: p.documentId, partyId: p.partyId }
  } catch (e) {
    if (e instanceof jwt.TokenExpiredError) return { ok: false, reason: "expired" }
    if (e instanceof Error && e.message.startsWith("JWT_SECRET")) throw e
    return { ok: false, reason: "invalid" }
  }
}

export function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex")
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/
export function isValidEmail(email: unknown): email is string {
  return typeof email === "string" && email.length <= 254 && EMAIL_RE.test(email)
}

export interface SignatureInput {
  signature?: unknown
  signerName?: unknown
  consent?: unknown
}

/** Returns an error message, or null if the submitted signature is acceptable. */
export function signatureInputProblem(input: SignatureInput): string | null {
  if (input.consent !== true) return "You must agree to sign electronically."
  if (typeof input.signerName !== "string" || input.signerName.trim().length < 2) return "Please type your full name."
  if (input.signerName.length > MAX_NAME_CHARS) return "Name is too long."
  const sig = input.signature
  if (typeof sig !== "string" || sig.trim() === "") return "Please add your signature."
  if (sig.length > MAX_SIGNATURE_CHARS) return "Signature image is too large."
  if (sig.startsWith("data:") && !/^data:image\/(png|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(sig)) {
    return "Signature must be an image."
  }
  return null
}

export function clientIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for")
  return (fwd ? fwd.split(",")[0].trim() : req.headers.get("x-real-ip")) || null
}

export class SigningError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

/**
 * Record one party's signature. Signatures are final: a second attempt for the same party
 * is refused rather than overwriting the first. Captures the evidence needed to show who
 * signed what, when: typed name, consent wording, IP, user agent and a SHA-256 of the
 * exact document text that was signed.
 */
export async function recordSignature(opts: {
  documentId: string
  partyId: string
  input: SignatureInput
  req: Request
  userId?: string | null
}) {
  const problem = signatureInputProblem(opts.input)
  if (problem) throw new SigningError(problem, 400)

  const party = await prisma.documentParty.findFirst({
    where: { id: opts.partyId, documentId: opts.documentId },
    include: { document: { select: { id: true, content: true, deletedAt: true } } },
  })
  if (!party?.document || party.document.deletedAt) throw new SigningError("Document not found", 404)

  try {
    const sig = await prisma.documentSignature.create({
      data: {
        documentId: opts.documentId,
        partyId: party.id,
        userId: opts.userId ?? null,
        signature: opts.input.signature as string,
        signerName: (opts.input.signerName as string).trim(),
        signerEmail: party.email,
        ipAddress: clientIp(opts.req),
        userAgent: opts.req.headers.get("user-agent")?.slice(0, 500) ?? null,
        contentHash: hashContent(party.document.content),
        consentText: CONSENT_TEXT,
      },
    })
    await markSignedIfComplete(opts.documentId)
    return sig
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new SigningError("This party has already signed.", 409)
    }
    throw e
  }
}

async function markSignedIfComplete(documentId: string) {
  const parties = await prisma.documentParty.findMany({
    where: { documentId },
    select: { _count: { select: { signatures: true } } },
  })
  if (parties.length > 0 && parties.every((p) => p._count.signatures > 0)) {
    await prisma.document.update({ where: { id: documentId }, data: { status: "signed" } })
  }
}

/** Parties of a document with their signed state, for the owner's views. */
export async function partiesWithStatus(documentId: string) {
  const parties = await prisma.documentParty.findMany({
    where: { documentId },
    orderBy: { createdAt: "asc" },
    include: { signatures: { select: { signedAt: true, signerName: true }, take: 1 } },
  })
  return parties.map(({ signatures, ...p }) => ({
    ...p,
    signed: signatures.length > 0,
    signedAt: signatures[0]?.signedAt ?? null,
    signedAs: signatures[0]?.signerName ?? null,
  }))
}

export async function documentHasSignatures(documentId: string): Promise<boolean> {
  return (await prisma.documentSignature.count({ where: { documentId } })) > 0
}
