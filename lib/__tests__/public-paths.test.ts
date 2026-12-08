/**
 * @jest-environment node
 */
import { isPublicPath } from "../public-paths"

describe("isPublicPath", () => {
  it.each([
    "/",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/verify-email",
    "/verify-request",
    "/free-samples",
    "/free-samples/",
    "/sign/abc123",
    "/sign/eyJhbGciOiJIUzI1NiJ9.eyJkb2N1bWVudElkIjoiMSJ9.sig",
    "/review/9f8e7d",
    "/document-preview/nda",
  ])("public: %s", (p) => expect(isPublicPath(p)).toBe(true))

  it.each([
    "/dashboard",
    "/dashboard/documents/abc",
    "/dashboard/billing",
    "/admin",
    "/admin/users",
    "/payment",
    "/sign", // needs a token
    "/sign/abc/extra", // only one segment allowed
    "/review/abc/approve",
    "/signups",
    "/loginx",
    "/free-samples/secret",
    "/document-preview/nda/edit",
  ])("protected: %s", (p) => expect(isPublicPath(p)).toBe(false))
})
