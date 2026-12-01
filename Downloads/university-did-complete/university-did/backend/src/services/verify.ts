import { decodeJWT, verifyJWT } from "did-jwt";
import { Resolver, ResolverRegistry } from "did-resolver";
import { getResolver as ethrResolver } from "ethr-did-resolver";
import { keccak256, toUtf8Bytes, ZeroAddress } from "ethers";
import { getChain } from "../chain";
import { env } from "../config";
import { addressFromDid } from "./did";
import { isSdJwt, resolveClaims, splitSdJwt } from "./sdjwt";
import type { PresentationRequest } from "./requests";

export type CheckStatus = "pass" | "fail" | "skipped";

export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  detail?: string;
}

export interface VerificationResult {
  passed: boolean;
  reason: string | null; // first failure, in plain words (e.g. "Credential has been revoked")
  checks: Check[];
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

/** Everything that talks to the outside world, injectable so the logic can be unit-tested. */
export interface VerifyDeps {
  resolver: Resolver;
  isTrusted: (issuerAddress: string) => Promise<boolean>;
  getRecord: (hash: string) => Promise<{ issuer: string; revoked: boolean }>;
}

export function chainDeps(): VerifyDeps {
  const c = getChain();
  const networks = [{ name: env.DID_NETWORK, chainId: env.CHAIN_ID, rpcUrl: env.RPC_URL, registry: c.addresses.didRegistry }];
  const registry: ResolverRegistry = ethrResolver({ networks });
  return {
    resolver: new Resolver(registry),
    isTrusted: (a) => c.trusted.isTrusted(a),
    getRecord: async (h) => {
      const r = await c.revocation.getRecord(h);
      return { issuer: r.issuer as string, revoked: r.revoked as boolean };
    },
  };
}

const ORDER: [string, string][] = [
  ["issuer_signature", "Issuer signature is valid"],
  ["issuer_trusted", "Issuer is in the Trusted Issuer Registry"],
  ["holder_signature", "Presentation is signed by the holder's DID key"],
  ["holder_binding", "Credential was issued to the presenting holder"],
  ["nonce_fresh", "Nonce is fresh (matches this request, not used before)"],
  ["not_expired", "Credential has not expired"],
  ["anchored", "Credential hash is anchored on-chain by its issuer"],
  ["not_revoked", "Credential has not been revoked"],
  ["type_match", "Credential type matches the request"],
  ["claims_satisfied", "Requested claims are disclosed and satisfied"],
];

/** Derived yes/no claims must be exactly `true` to count as satisfied. */
const BOOLEAN_CLAIM = /^(cgpa|sgpa)_gte_|^(degreeCompleted|semesterPassed)$/;

const msg = (e: unknown) => String((e as any)?.message ?? e).slice(0, 200);

/** Runs all checks and returns a full PASS/FAIL checklist (it never throws for bad input). */
export async function verifyPresentation(vpJwt: string, req: PresentationRequest, deps: VerifyDeps, now: Date = new Date()): Promise<VerificationResult> {
  const checks = new Map<string, Check>(ORDER.map(([id, label]) => [id, { id, label, status: "skipped" as CheckStatus, detail: "Not checked" }]));
  const set = (id: string, ok: boolean, detail?: string) => checks.set(id, { ...checks.get(id)!, status: ok ? "pass" : "fail", detail });
  let credential: VerificationResult["credential"];

  const finish = (): VerificationResult => {
    const list = ORDER.map(([id]) => checks.get(id)!);
    const firstFail = list.find((c) => c.status === "fail");
    const passed = list.every((c) => c.status === "pass");
    return { passed, reason: passed ? null : firstFail ? failureReason(firstFail) : "Verification incomplete", checks: list, credential, verifiedAt: now.toISOString() };
  };

  // --- parse the presentation ---
  let vp: any;
  try {
    vp = decodeJWT(vpJwt).payload;
  } catch (e) {
    set("holder_signature", false, "Presentation is malformed");
    return finish();
  }
  const holderDid: string = String(vp.iss ?? "");
  const vcJwt = vp.vp?.verifiableCredential?.[0];

  // --- 3. holder signature (+ audience binding) ---
  try {
    const v = await verifyJWT(vpJwt, { resolver: deps.resolver, audience: req.audience, proofPurpose: "authentication", policies: { exp: true } });
    set("holder_signature", v.verified && v.issuer === holderDid, `Signed by ${holderDid}`);
  } catch (e) {
    set("holder_signature", false, msg(e));
  }

  // --- 5. nonce / replay / request expiry ---
  const nonceOk = vp.nonce === req.nonce;
  if (!nonceOk) set("nonce_fresh", false, "Nonce does not match this request");
  else if (req.used) set("nonce_fresh", false, "This request was already used (replay)");
  else if (now.getTime() > req.expiresAt) set("nonce_fresh", false, "The request has expired");
  else set("nonce_fresh", true, "Matches the request and is being used for the first time");

  if (typeof vcJwt !== "string") {
    set("issuer_signature", false, "No credential in the presentation");
    return finish();
  }

  // --- parse the credential (plain VC-JWT or SD-JWT with disclosures) ---
  const sd = isSdJwt(vcJwt);
  let issuerJwt = vcJwt;
  let vc: any;
  let subject: Record<string, unknown>;
  let typeName = "";
  try {
    if (sd) {
      const parts = splitSdJwt(vcJwt);
      issuerJwt = parts.jwt;
      vc = decodeJWT(issuerJwt).payload;
      subject = resolveClaims(vc, parts.disclosures).claims; // throws if a disclosure was altered or foreign
      typeName = String(vc.vct ?? "");
    } else {
      vc = decodeJWT(vcJwt).payload;
      subject = vc.vc?.credentialSubject ?? {};
      typeName = vc.vc?.type?.[vc.vc.type.length - 1] ?? "";
    }
  } catch (e) {
    set("issuer_signature", false, sd ? `Selective-disclosure data is invalid: ${msg(e)}` : "Credential is malformed");
    return finish();
  }
  const issuerDid = String(vc.iss ?? "");
  const hash = keccak256(toUtf8Bytes(issuerJwt));
  const { _sd: _hidden, _sd_alg: _alg, vct: _vct, ...visibleSubject } = subject as Record<string, unknown>;
  void _hidden;
  void _alg;
  void _vct;
  credential = {
    type: typeName,
    issuer: issuerDid,
    holder: holderDid,
    subject: sd ? visibleSubject : subject,
    issuedAt: vc.nbf ? new Date(vc.nbf * 1000).toISOString() : null,
    expiresAt: vc.exp ? new Date(vc.exp * 1000).toISOString() : null,
    hash,
  };

  // --- 1. issuer signature (expiry is judged separately below) ---
  let issuerAddress = "";
  try {
    const v = await verifyJWT(issuerJwt, { resolver: deps.resolver, proofPurpose: "assertionMethod", policies: { exp: false, nbf: false, iat: false, aud: false } });
    set("issuer_signature", v.verified, `Signed by ${v.issuer}`);
    issuerAddress = addressFromDid(issuerDid);
  } catch (e) {
    set("issuer_signature", false, msg(e));
  }

  // --- 2. trusted issuer (on-chain) ---
  try {
    const addr = addressFromDid(issuerDid);
    const ok = await deps.isTrusted(addr);
    set("issuer_trusted", ok, ok ? "Registered and active" : "Issuer is not registered or has been deactivated");
  } catch (e) {
    set("issuer_trusted", false, `Could not query the registry: ${msg(e)}`);
  }

  // --- 4. holder binding ---
  const bound = String(vc.sub ?? "").toLowerCase() === holderDid.toLowerCase() && holderDid !== "";
  set("holder_binding", bound, bound ? "Subject DID equals the presenter" : "Credential was issued to a different DID");

  // --- 6. validity window ---
  const t = Math.floor(now.getTime() / 1000);
  if (vc.nbf && vc.nbf > t + 60) set("not_expired", false, "Credential is not valid yet");
  else if (vc.exp && vc.exp <= t) set("not_expired", false, `Expired on ${new Date(vc.exp * 1000).toLocaleDateString()}`);
  else set("not_expired", true, vc.exp ? `Valid until ${new Date(vc.exp * 1000).toLocaleDateString()}` : "No expiry date");

  // --- 7 + 8. anchoring and revocation (on-chain) ---
  try {
    const rec = await deps.getRecord(hash);
    const anchored = rec.issuer !== ZeroAddress && issuerAddress !== "" && rec.issuer.toLowerCase() === issuerAddress.toLowerCase();
    set("anchored", anchored, anchored ? "Found on-chain, recorded by the same issuer" : "Hash was never anchored by this issuer");
    set("not_revoked", !rec.revoked, rec.revoked ? "Revoked by the issuer" : "Not revoked");
  } catch (e) {
    set("anchored", false, `Could not query the chain: ${msg(e)}`);
    set("not_revoked", false, `Could not query the chain: ${msg(e)}`);
  }

  // --- type requested ---
  const typeOk = req.credentialType === "ANY" || req.credentialType === typeName;
  set("type_match", typeOk, typeOk ? typeName : `Expected ${req.credentialType} but received ${typeName || "unknown"}`);

  // --- requested claims (selective disclosure) ---
  const wanted = req.requestedClaims ?? [];
  if (wanted.length === 0) set("claims_satisfied", true, "No specific claims were requested");
  else {
    const missing = wanted.filter((c) => !(c in subject));
    const unmet = wanted.filter((c) => c in subject && BOOLEAN_CLAIM.test(c) && subject[c] !== true);
    if (missing.length) set("claims_satisfied", false, `Not disclosed by the holder: ${missing.join(", ")}`);
    else if (unmet.length) set("claims_satisfied", false, `Requirement not met: ${unmet.join(", ")}`);
    else set("claims_satisfied", true, `Disclosed: ${wanted.join(", ")}`);
  }

  return finish();
}

function failureReason(c: Check): string {
  switch (c.id) {
    case "not_revoked":
      return "Credential has been revoked";
    case "not_expired":
      return "Credential has expired";
    case "issuer_trusted":
      return "Issuer is not trusted";
    case "nonce_fresh":
      return "Replay or stale request";
    case "issuer_signature":
      return "Issuer signature is invalid";
    case "holder_signature":
      return "Holder signature is invalid";
    case "holder_binding":
      return "Credential does not belong to the presenter";
    case "anchored":
      return "Credential is not anchored on-chain";
    case "type_match":
      return "Wrong credential type";
    case "claims_satisfied":
      return "Requested information was not provided or not satisfied";
    default:
      return c.label;
  }
}
