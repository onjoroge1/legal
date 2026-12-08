// Shared by server and browser code: no Node-only imports here.
export const PASSWORD_MIN_LENGTH = 8 // matches the signup form
export const PASSWORD_MAX_LENGTH = 72 // bcrypt ignores bytes beyond 72

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string") return "Password is required"
  if (password.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_LENGTH) return `Password must be at most ${PASSWORD_MAX_LENGTH} characters`
  return null
}
