/**
 * @jest-environment node
 */
import fs from "fs"
import path from "path"
import { PDFDocument, StandardFonts } from "pdf-lib"
import { convertToPDF, toEncodable } from "../document-converter"
import { fillTemplate } from "../../lib/template-placeholders"

describe("toEncodable", () => {
  it("maps symbols, strips accents and replaces the rest with ?", async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica)
    expect(toEncodable("□ Yes ☑ No", font)).toBe("[ ] Yes [X] No")
    expect(toEncodable("Łukasz Dvořák", font)).toBe("Lukasz Dvorák") // ř -> r; á is WinAnsi and kept
    expect(toEncodable("José Müller", font)).toBe("José Müller") // WinAnsi supports these as-is
    expect(toEncodable("王 Li", font)).toBe("? Li")
  })
})

describe("convertToPDF", () => {
  // Regression: the Eviction Notice template contains "□", which made every PDF
  // download of it throw "WinAnsi cannot encode".
  it("produces a PDF for the real Eviction Notice template with non-Latin answers", async () => {
    const backup = JSON.parse(
      fs.readFileSync(path.join(__dirname, "../../prisma/backups/backup-2025-04-19T14-43-28-182Z.json"), "utf8")
    )
    const template = backup.templates.find((t: { name: string }) => t.name === "Eviction Notice")
    expect(template.content).toContain("□")
    const { content } = fillTemplate(template.content, { landlordName: "Łukasz Dvořák", tenantName: "王小明" })

    const blob = await convertToPDF(content, template.name)
    const bytes = Buffer.from(await blob.arrayBuffer())
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-")
    const parsed = await PDFDocument.load(bytes)
    expect(parsed.getPageCount()).toBeGreaterThan(0)
  })
})
