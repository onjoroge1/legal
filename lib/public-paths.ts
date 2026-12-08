// Pages that must work without logging in. Everything else requires a session.
// Kept free of Node-only imports: it runs in the Edge middleware.

const PUBLIC_EXACT = new Set([
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password", // link from the password-reset email
  "/verify-email", // link from the signup confirmation email
  "/verify-request", // NextAuth "check your email" page
  "/free-samples", // marketing page, linked from the site footer
])

// One dynamic segment only, e.g. /sign/<token>. These pages are for people who may not
// have an account (signers, reviewers, visitors); access is controlled by the token in
// the link and checked by the API each page calls.
const PUBLIC_DYNAMIC = [
  /^\/sign\/[^/]+$/, // e-signature link sent to each party
  /^\/review\/[^/]+$/, // document review link sent to reviewers
  /^\/document-preview\/[^/]+$/, // static sample-document previews
]

export function isPublicPath(path: string): boolean {
  const normalized = path.length > 1 ? path.replace(/\/+$/, "") : path
  return PUBLIC_EXACT.has(normalized) || PUBLIC_DYNAMIC.some((re) => re.test(normalized))
}
