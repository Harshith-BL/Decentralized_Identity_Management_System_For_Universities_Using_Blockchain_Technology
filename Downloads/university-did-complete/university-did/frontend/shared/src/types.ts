export type CheckStatus = "pass" | "fail" | "skipped";

export interface VerifyCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail?: string;
}

export interface VerificationResult {
  passed: boolean;
  reason: string | null;
  checks: VerifyCheck[];
  credential?: {
    type: string;
    issuer: string;
    holder: string;
    subject: Record<string, unknown>;
    issuedAt: string | null;
    expiresAt: string | null;
    hash: string;
  };
  verifiedAt: string;
}

export interface PresentationRequestView {
  id: string;
  nonce: string;
  audience: string;
  verifierName: string;
  purpose: string;
  credentialType: string;
  requestedClaims: string[];
  createdAt: string;
  expiresAt: string;
}
