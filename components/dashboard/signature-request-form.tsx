"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Plus, Trash2, Send } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/components/ui/use-toast"

interface Signer {
  key: string
  name: string
  email: string
  role: string
  signed: boolean
}

interface SignatureRequestFormProps {
  documentId: string
  parties: Array<{ id: string; name: string; email: string | null; type?: string; signed?: boolean }>
  onSent?: () => void
}

const ROLES = ["Client", "Service Provider", "Witness", "Signer", "Other"]

/**
 * Edits the signer list locally and sends it to the server in one request. Signing links
 * are created and emailed by the server; the browser never sees the signing secret.
 */
export default function SignatureRequestForm({ documentId, parties, onSent }: SignatureRequestFormProps) {
  const [signers, setSigners] = useState<Signer[]>(() =>
    parties.length
      ? parties.map((p) => ({
          key: p.id,
          name: p.name || "",
          email: p.email || "",
          role: p.type && ROLES.includes(p.type) ? p.type : "Signer",
          signed: !!p.signed,
        }))
      : [{ key: "new-0", name: "", email: "", role: "Signer", signed: false }]
  )
  const [message, setMessage] = useState("Please review and sign this document.")
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { toast } = useToast()

  const addSigner = () =>
    setSigners((s) => [...s, { key: `new-${Date.now()}`, name: "", email: "", role: "Signer", signed: false }])
  const removeSigner = (key: string) => setSigners((s) => s.filter((x) => x.key !== key))
  const updateSigner = (key: string, field: "name" | "email" | "role", value: string) =>
    setSigners((s) => s.map((x) => (x.key === key ? { ...x, [field]: value } : x)))

  const handleSendRequest = async () => {
    setError(null)
    if (signers.some((s) => !s.name.trim() || !s.email.trim())) {
      setError("Every signer needs a name and an email address.")
      return
    }
    const emails = signers.map((s) => s.email.trim().toLowerCase())
    if (new Set(emails).size !== emails.length) {
      setError("Each signer needs a different email address.")
      return
    }

    setIsLoading(true)
    try {
      const response = await fetch(`/api/documents/${documentId}/send-signature-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signers: signers.map((s) => ({ name: s.name, email: s.email, role: s.role })),
          message,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(data.error || "Failed to send signature requests.")
        return
      }
      const failed: string[] = (data.results ?? []).filter((r: any) => !r.sent).map((r: any) => r.email)
      toast({
        title: failed.length ? "Some requests failed" : "Signature requests sent",
        description: failed.length
          ? `Sent ${data.sent}. Could not email: ${failed.join(", ")}`
          : `Sent ${data.sent} signing link${data.sent === 1 ? "" : "s"}.`,
        variant: failed.length ? "destructive" : undefined,
      })
      onSent?.()
    } catch {
      setError("Failed to send signature requests.")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <h3 className="text-sm font-medium">Signers</h3>
        {signers.map((signer, index) => (
          <div key={signer.key} className="flex items-start gap-3 border rounded-md p-4" data-testid="signer-row">
            <div className="flex-1 grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor={`name-${index}`}>Name</Label>
                <Input
                  id={`name-${index}`}
                  value={signer.name}
                  disabled={signer.signed}
                  onChange={(e) => updateSigner(signer.key, "name", e.target.value)}
                  placeholder="Full name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`email-${index}`}>Email</Label>
                <Input
                  id={`email-${index}`}
                  type="email"
                  value={signer.email}
                  disabled={signer.signed}
                  onChange={(e) => updateSigner(signer.key, "email", e.target.value)}
                  placeholder="Email address"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`role-${index}`}>Role</Label>
                <Select
                  value={signer.role}
                  disabled={signer.signed}
                  onValueChange={(value) => updateSigner(signer.key, "role", value)}
                >
                  <SelectTrigger id={`role-${index}`}>
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              {signer.signed && <Badge>Signed</Badge>}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => removeSigner(signer.key)}
                disabled={signer.signed || signers.length <= 1}
              >
                <Trash2 className="h-4 w-4 text-red-500" />
                <span className="sr-only">Remove</span>
              </Button>
            </div>
          </div>
        ))}
        <Button variant="outline" onClick={addSigner} className="gap-1">
          <Plus className="h-4 w-4" />
          Add Another Signer
        </Button>
      </div>

      <div className="space-y-2">
        <Label htmlFor="message">Email Message</Label>
        <Textarea
          id="message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Add a message to the email"
          rows={3}
        />
        <p className="text-sm text-muted-foreground">
          Each signer gets a personal link by email. Links expire after 14 days. Signers who have already
          signed are not emailed again.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-600" data-testid="request-error">
          {error}
        </p>
      )}

      <div className="pt-2 flex justify-end">
        <Button className="gap-1" onClick={handleSendRequest} disabled={isLoading}>
          <Send className="h-4 w-4" />
          {isLoading ? "Sending..." : "Send Signature Requests"}
        </Button>
      </div>
    </div>
  )
}
