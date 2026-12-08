"use client"

import { useEffect, useState, use } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { CheckCircle2 } from "lucide-react"
import SignaturePad, { SignatureSubmission } from "@/components/dashboard/signature-pad"

interface SignParty {
  id: string
  name: string
  type: string
  signed: boolean
  signedAt: string | null
  signedAs: string | null
}

interface SignDocument {
  id: string
  title: string
  content: string
}

export default function PublicSignPage(props: { params: Promise<{ token: string }> }) {
  const { token } = use(props.params)
  const [document, setDocument] = useState<SignDocument | null>(null)
  const [party, setParty] = useState<SignParty | null>(null)
  const [consentText, setConsentText] = useState("")
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const response = await fetch(`/api/sign/${token}`)
        const data = await response.json().catch(() => ({}))
        if (cancelled) return
        if (!response.ok) {
          setLoadError(data.error || "This signing link is invalid or has expired.")
          return
        }
        setDocument(data.document)
        setParty(data.party)
        setConsentText(data.consentText)
      } catch {
        if (!cancelled) setLoadError("Could not load the document. Please try again.")
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  const handleSubmit = async (submission: SignatureSubmission) => {
    const response = await fetch(`/api/sign/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(submission),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return data.error || "Could not save your signature."
    setParty((p) =>
      p ? { ...p, signed: true, signedAt: new Date().toISOString(), signedAs: submission.signerName } : p
    )
    return null
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    )
  }

  if (loadError || !document || !party) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Signing link unavailable</h1>
          <p className="text-muted-foreground">{loadError ?? "This signing link is invalid or has expired."}</p>
          <p className="text-muted-foreground mt-2">Ask the sender to send you a new link.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="container max-w-4xl py-8">
      <Card>
        <CardHeader>
          <CardTitle>{document.title}</CardTitle>
          <CardDescription>Please read the whole document before signing.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="prose max-w-none">
            <div className="whitespace-pre-wrap">{document.content}</div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Signing as: {party.name}</h3>
              <Badge variant={party.signed ? "default" : "secondary"}>
                {party.signed ? "Signed" : "Pending Signature"}
              </Badge>
            </div>
            <div className="border rounded-md p-4 min-h-[100px] bg-gray-50">
              {party.signed ? (
                <div className="text-center" data-testid="signed-confirmation">
                  <CheckCircle2 className="h-8 w-8 text-green-500 mx-auto mb-2" />
                  <p className="text-sm text-gray-600">
                    Signed{party.signedAs ? ` by ${party.signedAs}` : ""}
                    {party.signedAt ? ` on ${new Date(party.signedAt).toLocaleString()}` : ""}
                  </p>
                </div>
              ) : (
                <SignaturePad
                  idPrefix="signer"
                  consentText={consentText}
                  defaultName={party.name}
                  onSubmit={handleSubmit}
                />
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
