"use client"

import { use, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Progress } from "@/components/ui/progress"
import { useToast } from "@/components/ui/use-toast"
import { extractPlaceholders, fillTemplate, type TemplatePlaceholder } from "@/lib/template-placeholders"

interface Template {
  id: string
  name: string
  description: string | null
  type: string
  content: string | null
  category: { id: string; name: string } | null
}

type SaveStatus = "draft" | "completed"

export default function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const { toast } = useToast()
  const [formData, setFormData] = useState<Record<string, string>>({})
  const [selectedSection, setSelectedSection] = useState<string | null>(null)
  const [saving, setSaving] = useState<SaveStatus | null>(null)

  const { data: template, isLoading, error } = useQuery<Template>({
    queryKey: ["template", id],
    queryFn: async () => {
      const response = await fetch(`/api/templates/${id}`)
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(errorData.error || "Failed to fetch template")
      }
      return response.json()
    },
  })

  const fields = useMemo(() => extractPlaceholders(template?.content), [template?.content])

  const sections = useMemo(() => {
    const order: string[] = []
    const bySection: Record<string, TemplatePlaceholder[]> = {}
    for (const f of fields) {
      if (!bySection[f.section]) {
        bySection[f.section] = []
        order.push(f.section)
      }
      bySection[f.section].push(f)
    }
    return { order, bySection }
  }, [fields])

  const currentSection = selectedSection ?? sections.order[0] ?? null
  const filledCount = fields.filter((f) => (formData[f.key] ?? "").trim() !== "").length
  const progress = fields.length > 0 ? (filledCount / fields.length) * 100 : 0
  const preview = useMemo(
    () => (template?.content ? fillTemplate(template.content, formData).content : ""),
    [template?.content, formData]
  )
  const hasContent = !!template?.content?.trim()

  const handleChange = (key: string, value: string) => setFormData((prev) => ({ ...prev, [key]: value }))

  async function save(status: SaveStatus) {
    if (!template) return
    if (status === "completed") {
      const blanks = fields.filter((f) => (formData[f.key] ?? "").trim() === "")
      if (
        blanks.length > 0 &&
        !window.confirm(
          `${blanks.length} field(s) are still empty and will appear as blank lines:\n\n` +
            blanks.slice(0, 10).map((b) => `• ${b.label}`).join("\n") +
            (blanks.length > 10 ? `\n…and ${blanks.length - 10} more` : "") +
            "\n\nGenerate anyway?"
        )
      ) {
        return
      }
    }

    setSaving(status)
    try {
      const response = await fetch(`/api/templates/${template.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values: formData, status }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        toast({
          title: response.status === 403 ? "Upgrade required" : "Could not save document",
          description: data.error || "Please try again.",
          variant: "destructive",
        })
        if (data.redirectTo) router.push(data.redirectTo)
        return
      }
      toast({
        title: status === "draft" ? "Draft saved" : "Document generated",
        description: template.name,
      })
      router.push(`/dashboard/documents/${data.id}`)
    } catch {
      toast({ title: "Could not save document", description: "Network error. Please try again.", variant: "destructive" })
    } finally {
      setSaving(null)
    }
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh]">
        <div className="text-destructive mb-4">{error instanceof Error ? error.message : "Failed to load template"}</div>
        <Button variant="outline" onClick={() => router.back()}>
          Go Back
        </Button>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-6">
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Back">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-3xl font-bold">
            {isLoading ? <span className="text-muted-foreground">Loading template...</span> : template?.name ?? "Document Form"}
          </h1>
          <p className="text-muted-foreground">{template?.description || "Fill out the form below to generate your document"}</p>
          {template?.category && <p className="text-sm text-muted-foreground mt-1">Category: {template.category.name}</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!hasContent || saving !== null} onClick={() => save("draft")}>
            {saving === "draft" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Draft
          </Button>
          <Button disabled={!hasContent || saving !== null} onClick={() => save("completed")}>
            {saving === "completed" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Generate Document
          </Button>
        </div>
      </div>

      {!isLoading && template && !hasContent && (
        <Card className="mb-6">
          <CardContent className="py-6 text-muted-foreground">
            This template isn&apos;t available yet. Please choose another document.
          </CardContent>
        </Card>
      )}

      {hasContent && (
        <>
          <Card className="mb-6">
            <CardHeader>
              <CardTitle>Form Progress</CardTitle>
              <CardDescription>
                {filledCount} of {fields.length} fields completed. Empty fields appear as blank lines in the document.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Progress value={progress} className="w-full" />
            </CardContent>
          </Card>

          <div className="flex flex-col lg:flex-row gap-6">
            <div className="lg:w-56 flex-shrink-0">
              <Card>
                <CardHeader>
                  <CardTitle>Sections</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1">
                  {sections.order.map((section) => (
                    <button
                      key={section}
                      onClick={() => setSelectedSection(section)}
                      className={`w-full text-left px-3 py-2 rounded-md text-sm ${
                        currentSection === section ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                      }`}
                    >
                      {section}
                    </button>
                  ))}
                </CardContent>
              </Card>
            </div>

            <div className="flex-1 min-w-0">
              <Card>
                <CardHeader>
                  <CardTitle>{currentSection}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {(currentSection ? sections.bySection[currentSection] ?? [] : []).map((field) => (
                    <div key={field.key} className="space-y-2">
                      <Label htmlFor={`field-${field.key}`}>{field.label}</Label>
                      {field.inputType === "textarea" ? (
                        <Textarea
                          id={`field-${field.key}`}
                          value={formData[field.key] ?? ""}
                          onChange={(e) => handleChange(field.key, e.target.value)}
                        />
                      ) : (
                        <Input
                          id={`field-${field.key}`}
                          type={field.inputType === "date" ? "date" : "text"}
                          value={formData[field.key] ?? ""}
                          onChange={(e) => handleChange(field.key, e.target.value)}
                        />
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            <div className="lg:w-[40%] flex-shrink-0">
              <Card>
                <CardHeader>
                  <CardTitle>Preview</CardTitle>
                </CardHeader>
                <CardContent>
                  <pre
                    data-testid="document-preview"
                    className="whitespace-pre-wrap font-serif text-sm leading-relaxed max-h-[70vh] overflow-auto"
                  >
                    {preview}
                  </pre>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
