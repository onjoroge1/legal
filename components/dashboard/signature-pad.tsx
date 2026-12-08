"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import SignatureCanvas from "@/components/dashboard/signature-canvas"

export interface SignatureSubmission {
  signature: string
  signerName: string
  consent: true
}

interface SignaturePadProps {
  /** Shown next to the checkbox; must match the wording the server records (lib/signing CONSENT_TEXT). */
  consentText: string
  defaultName?: string
  idPrefix: string
  /** Resolve with an error message to show, or null on success. */
  onSubmit: (submission: SignatureSubmission) => Promise<string | null>
}

/**
 * Collects what the server requires before it accepts a signature: an explicit agreement to
 * sign electronically and the signer's typed full name, plus the drawn/typed/uploaded mark.
 */
export default function SignaturePad({ consentText, defaultName = "", idPrefix, onSubmit }: SignaturePadProps) {
  const [signerName, setSignerName] = useState(defaultName)
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleSign = async (signature: string) => {
    if (!consent) return setError("Please tick the box to agree to sign electronically.")
    if (signerName.trim().length < 2) return setError("Please type your full legal name.")
    setBusy(true)
    setError(null)
    try {
      setError(await onSubmit({ signature, signerName: signerName.trim(), consent: true }))
    } catch {
      setError("Could not save your signature. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4" aria-busy={busy}>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-name`}>Full legal name</Label>
        <Input
          id={`${idPrefix}-name`}
          value={signerName}
          onChange={(e) => setSignerName(e.target.value)}
          placeholder="Your full name"
          autoComplete="name"
        />
      </div>
      <label htmlFor={`${idPrefix}-consent`} className="flex items-start gap-2 text-sm">
        <input
          id={`${idPrefix}-consent`}
          type="checkbox"
          className="mt-1"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span>{consentText}</span>
      </label>
      <SignatureCanvas onSign={handleSign} />
      {error && (
        <p className="text-sm text-red-600" data-testid="signature-error">
          {error}
        </p>
      )}
    </div>
  )
}
