import { Resend } from "resend"

if (!process.env.RESEND_API_KEY) {
  console.warn("[Email] RESEND_API_KEY is not configured. Email functionality will be disabled.")
} else {
  console.log("[Email] Resend API key configured successfully")
}

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

interface SendVerificationEmailParams {
  to: string
  name: string
  verificationToken: string
}

interface SendPasswordResetEmailParams {
  to: string
  name: string
  resetToken: string
}

export async function sendVerificationEmail({
  to,
  name,
  verificationToken,
}: SendVerificationEmailParams) {
  console.log("[Email] Starting verification email process for:", to)
  
  if (!resend) {
    console.warn("[Email] Skipping verification email - Resend is not configured")
    return
  }

  const verificationUrl = `${process.env.NEXT_PUBLIC_APP_URL}/verify-email?token=${verificationToken}`
  console.log("[Email] Generated verification URL:", verificationUrl)

  try {
    console.log("[Email] Attempting to send verification email")
    const result = await resend.emails.send({
      from: "Legal Law Docs <noreply@legallawdocs.com>",
      to,
      subject: "Verify your email address",
      html: `
        <div>
          <h1>Welcome to Legal Law Docs!</h1>
          <p>Hi ${name},</p>
          <p>Thank you for signing up. Please verify your email address by clicking the link below:</p>
          <p><a href="${verificationUrl}">${verificationUrl}</a></p>
          <p>This link will expire in 24 hours.</p>
          <p>If you didn't create an account, you can safely ignore this email.</p>
        </div>
      `,
    })
    if (result.error) throw new Error(`Email provider error: ${result.error.message}`)
    console.log("[Email] Verification email sent successfully:", result)
  } catch (error) {
    console.error("[Email] Error sending verification email:", error)
    throw new Error("Failed to send verification email")
  }
}

export async function sendPasswordResetEmail({
  to,
  name,
  resetToken,
}: SendPasswordResetEmailParams) {
  console.log("[Email] Starting password reset email process for:", to)
  
  if (!resend) {
    console.warn("[Email] Skipping password reset email - Resend is not configured")
    return
  }

  const resetUrl = `${process.env.NEXT_PUBLIC_APP_URL}/reset-password?token=${resetToken}`

  try {
    console.log("[Email] Attempting to send password reset email")
    const result = await resend.emails.send({
      from: "Legal Law Docs <noreply@legallawdocs.com>",
      to,
      subject: "Reset your password",
      html: `
        <div>
          <h1>Reset Your Password</h1>
          <p>Hi ${name},</p>
          <p>We received a request to reset your password. Click the link below to create a new password:</p>
          <p><a href="${resetUrl}">${resetUrl}</a></p>
          <p>This link will expire in 1 hour.</p>
          <p>If you didn't request a password reset, you can safely ignore this email.</p>
        </div>
      `,
    })
    if (result.error) throw new Error(`Email provider error: ${result.error.message}`)
    console.log("[Email] Password reset email sent successfully:", result)
  } catch (error) {
    console.error("[Email] Error sending password reset email:", error)
    throw new Error("Failed to send password reset email")
  }
} 
const FROM = "Legal Law Docs <noreply@legallawdocs.com>"

/** Escape user-supplied text before putting it into email HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Unlike the older helpers, these throw when email isn't configured so callers can report it. */
function requireResend() {
  if (!resend) throw new Error("Email is not configured (RESEND_API_KEY missing)")
  return resend
}

export async function sendSignatureRequestEmail(opts: {
  to: string
  signerName: string
  senderName: string
  documentTitle: string
  link: string
  message?: string
  expiresInDays: number
}) {
  const result = await requireResend().emails.send({
    from: FROM,
    to: opts.to,
    subject: `Signature requested: ${opts.documentTitle}`.slice(0, 200),
    html: `
      <div>
        <p>Hi ${escapeHtml(opts.signerName)},</p>
        <p>${escapeHtml(opts.senderName)} has asked you to review and sign <strong>${escapeHtml(opts.documentTitle)}</strong>.</p>
        ${opts.message ? `<p style="white-space:pre-wrap">${escapeHtml(opts.message)}</p>` : ""}
        <p><a href="${escapeHtml(opts.link)}">Review and sign the document</a></p>
        <p>This link is personal to you and expires in ${opts.expiresInDays} days.</p>
      </div>
    `,
  })
  if ((result as { error?: unknown }).error) throw new Error("Email provider rejected the message")
}

export async function sendReviewRequestEmail(opts: {
  to: string
  senderName: string
  documentTitle: string
  documentType: string
  description?: string | null
  link: string
}) {
  const result = await requireResend().emails.send({
    from: FROM,
    to: opts.to,
    subject: `Review requested: ${opts.documentTitle}`.slice(0, 200),
    html: `
      <div>
        <p>${escapeHtml(opts.senderName)} has asked you to review a document.</p>
        <p><strong>Title:</strong> ${escapeHtml(opts.documentTitle)}<br/>
        <strong>Type:</strong> ${escapeHtml(opts.documentType)}</p>
        ${opts.description ? `<p><strong>Description:</strong> ${escapeHtml(opts.description)}</p>` : ""}
        <p><a href="${escapeHtml(opts.link)}">Review the document</a></p>
      </div>
    `,
  })
  if ((result as { error?: unknown }).error) throw new Error("Email provider rejected the message")
}
