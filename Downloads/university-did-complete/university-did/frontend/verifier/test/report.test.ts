import { describe, expect, it } from "vitest";
import { buildReportPdf } from "../src/report";

const request = { id: "abcdef123456", nonce: "n", audience: "a", verifierName: "Acme Corp HR", purpose: "Employment verification", credentialType: "UniversityDegreeCredential", requestedClaims: ["degreeCompleted"], createdAt: "2026-01-01T00:00:00Z", expiresAt: "2026-01-01T00:05:00Z" };
const checks = ["issuer_signature", "issuer_trusted", "holder_signature", "holder_binding", "nonce_fresh", "not_expired", "anchored", "not_revoked", "type_match", "claims_satisfied"].map((id) => ({ id, label: `Check ${id}`, status: "pass" as const, detail: "ok" }));
const base = { passed: true, reason: null, checks, verifiedAt: "2026-01-01T00:01:00Z", credential: { type: "UniversityDegreeCredential", issuer: "did:ethr:hardhat:0xabc", holder: "did:ethr:hardhat:0xdef", subject: { degreeCompleted: true, cgpa_gte_7_5: true }, issuedAt: "2026-01-01T00:00:00Z", expiresAt: null, hash: "0x" + "ab".repeat(32) } };

describe("PDF verification report", () => {
  it("produces a real PDF for a passing verification", () => {
    const bytes = new Uint8Array(buildReportPdf(base, request).output("arraybuffer"));
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
  });

  it("produces a PDF for a failed (revoked) verification, even when the checklist is long", () => {
    const failed = { ...base, passed: false, reason: "Credential has been revoked", checks: checks.map((c) => (c.id === "not_revoked" ? { ...c, status: "fail" as const, detail: "Revoked by the issuer".repeat(10) } : c)) };
    const doc = buildReportPdf(failed, request);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(new Uint8Array(doc.output("arraybuffer")).length).toBeGreaterThan(2000);
  });
});
