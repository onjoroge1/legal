/**
 * @jest-environment node
 */
import fs from "fs"
import path from "path"
import { BLANK, extractPlaceholders, fillTemplate, humanizeKey } from "../template-placeholders"

describe("extractPlaceholders", () => {
  it("finds {key}, [KEY] and {{key}} in order of first appearance, de-duplicated", () => {
    const content = "# Title\n{{a}} {b} [C_D]\n{b} again"
    expect(extractPlaceholders(content).map((p) => p.key)).toEqual(["a", "b", "C_D"])
  })

  it("assigns each placeholder to the heading it sits under (title heading -> General)", () => {
    const content = "# Lease\nDate: {date}\n## Parties\nLandlord: {landlordName}\n## Rent\nAmount: ${rentDue}"
    const fields = extractPlaceholders(content)
    expect(fields.map((f) => [f.key, f.section])).toEqual([
      ["date", "General"],
      ["landlordName", "Parties"],
      ["rentDue", "Rent"],
    ])
  })

  it("ignores lower-case brackets and markdown links", () => {
    const content = "See [the guide](http://x.y) and [optional text] but fill [NAME]"
    expect(extractPlaceholders(content).map((p) => p.key)).toEqual(["NAME"])
  })

  it("infers input types", () => {
    const types = Object.fromEntries(
      extractPlaceholders("{noticeDate} {propertyAddress} {tenantName} [FORMATION_DATE]").map((f) => [f.key, f.inputType])
    )
    expect(types).toEqual({ noticeDate: "date", propertyAddress: "textarea", tenantName: "text", FORMATION_DATE: "date" })
  })

  it("returns [] for empty content", () => {
    expect(extractPlaceholders(null)).toEqual([])
    expect(extractPlaceholders("")).toEqual([])
  })
})

describe("humanizeKey", () => {
  it.each([
    ["landlordName", "Landlord Name"],
    ["LLC_NAME", "LLC Name"],
    ["property_address", "Property Address"],
  ])("%s -> %s", (key, label) => expect(humanizeKey(key)).toBe(label))
})

describe("fillTemplate", () => {
  it("replaces all three syntaxes and keeps the literal $ before {rentDue}", () => {
    const out = fillTemplate("{{a}} / {b} / [C] / Amount: ${rentDue}", { a: "1", b: "2", C: "3", rentDue: "1,200" })
    expect(out.content).toBe("1 / 2 / 3 / Amount: $1,200")
    expect(out.unfilled).toEqual([])
  })

  it("renders missing or whitespace-only values as a visible blank and reports them", () => {
    const out = fillTemplate("Tenant: {tenantName}\nLLC: [LLC_NAME]", { tenantName: "   " })
    expect(out.content).toBe(`Tenant: ${BLANK}\nLLC: ${BLANK}`)
    expect(out.unfilled.sort()).toEqual(["LLC_NAME", "tenantName"])
  })

  it("does not re-substitute placeholder-looking text inside a user's answer", () => {
    const out = fillTemplate("{a} {b}", { a: "[B_SECRET] {b}", b: "x" })
    expect(out.content).toBe("[B_SECRET] {b} x")
  })
})

// Regression guard against the real template library: the old renderer only understood
// {{key}}, which matched none of the stored templates.
describe("real templates from the repository backup", () => {
  const backupPath = path.join(__dirname, "../../prisma/backups/backup-2025-04-19T14-43-28-182Z.json")
  const templates: { name: string; content: string | null }[] = JSON.parse(fs.readFileSync(backupPath, "utf8")).templates
  const withContent = templates.filter((t) => t.content && t.content.trim())

  it("has templates to test", () => {
    expect(withContent.length).toBeGreaterThan(30)
  })

  it.each(withContent.map((t) => [t.name, t.content as string]))(
    "%s: every placeholder is detected and filled",
    (_name, content) => {
      const fields = extractPlaceholders(content)
      expect(fields.length).toBeGreaterThan(0)
      const values = Object.fromEntries(fields.map((f) => [f.key, `<<${f.key}>>`]))
      const out = fillTemplate(content, values)
      expect(out.unfilled).toEqual([])
      for (const f of fields) expect(out.content).toContain(`<<${f.key}>>`)
      // Nothing placeholder-shaped is left behind.
      expect(out.content).not.toMatch(/\{\{?[A-Za-z][A-Za-z0-9_]*\}\}?|\[[A-Z][A-Z0-9_]*\](?!\()/)
    }
  )
})
