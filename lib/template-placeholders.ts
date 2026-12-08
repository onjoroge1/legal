/**
 * Placeholder handling for document templates.
 *
 * Templates in the database use three placeholder syntaxes, sometimes mixed:
 *   {{key}}   - double braces
 *   {key}     - single braces (most real-estate / family templates)
 *   [KEY]     - upper-case in square brackets (business-formation templates)
 *
 * The form shown to the customer is derived from the placeholders actually present in
 * the template, so every placeholder in the document gets an input and nothing is
 * silently left unreplaced.
 */

export type PlaceholderInputType = "text" | "textarea" | "date"

export interface TemplatePlaceholder {
  key: string
  label: string
  section: string
  inputType: PlaceholderInputType
}

export interface FillResult {
  content: string
  /** Placeholder keys that had no value and were rendered as a blank line. */
  unfilled: string[]
}

export const BLANK = "__________"

// One combined pattern, applied in a single pass, so text a user types that happens to
// look like a placeholder is never substituted again.
//   group 1: {{key}}   group 2: {key}   group 3: [KEY] (upper-case only, so ordinary
//   bracketed prose and markdown links are not touched)
const PLACEHOLDER =
  /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}|(?<!\{)\{([A-Za-z][A-Za-z0-9_]*)\}(?!\})|\[([A-Z][A-Z0-9_]*)\](?!\()/g

const ACRONYMS = new Set(["LLC", "EIN", "ID", "SSN", "US", "USA", "DBA", "CEO", "CFO", "HOA", "ZIP", "LP", "LLP", "PO"])

export function humanizeKey(key: string): string {
  const words = key
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean)
  return words
    .map((w) => {
      const upper = w.toUpperCase()
      if (ACRONYMS.has(upper)) return upper
      return upper.charAt(0) + w.slice(1).toLowerCase()
    })
    .join(" ")
}

function inferInputType(key: string): PlaceholderInputType {
  if (/date$/i.test(key) || /_DATE$/.test(key) || /^date$/i.test(key)) return "date"
  if (
    /(address|description|terms|details|list|reason|provision|signatures|occupants|process|events|purpose|instructions|consequences|restrictions|laws|notes|duties|responsibilities|clauses|contributions)/i.test(
      key
    )
  ) {
    return "textarea"
  }
  return "text"
}

function headingOf(line: string): string | null {
  const m = /^#{1,6}\s+(.+?)\s*$/.exec(line)
  return m ? m[1].replace(/[*_`]/g, "").trim() : null
}

/** Placeholders in order of first appearance, each tagged with the heading it sits under. */
export function extractPlaceholders(content: string | null | undefined): TemplatePlaceholder[] {
  if (!content) return []
  const seen = new Map<string, TemplatePlaceholder>()
  let section = "General"
  let firstHeading = true

  for (const line of content.split(/\r?\n/)) {
    const heading = headingOf(line)
    if (heading) {
      // The first top-level heading is the document title; keep "General" for it.
      if (firstHeading && /^#\s/.test(line)) {
        firstHeading = false
      } else {
        section = heading
        firstHeading = false
      }
    }
    for (const m of line.matchAll(PLACEHOLDER)) {
      const key = m[1] ?? m[2] ?? m[3]
      if (!seen.has(key)) {
        seen.set(key, { key, label: humanizeKey(key), section, inputType: inferInputType(key) })
      }
    }
  }
  return Array.from(seen.values())
}

function valueFor(values: Record<string, unknown>, key: string): string | null {
  const v = values[key]
  if (v === undefined || v === null) return null
  const s = String(v).trim()
  return s === "" ? null : s
}

/** Deterministically replace every placeholder; unfilled ones become a visible blank. */
export function fillTemplate(content: string, values: Record<string, unknown>): FillResult {
  const unfilled = new Set<string>()
  const filled = content.replace(PLACEHOLDER, (_match, k1?: string, k2?: string, k3?: string) => {
    const key = (k1 ?? k2 ?? k3) as string
    const v = valueFor(values, key)
    if (v === null) {
      unfilled.add(key)
      return BLANK
    }
    return v
  })
  return { content: filled, unfilled: Array.from(unfilled) }
}
