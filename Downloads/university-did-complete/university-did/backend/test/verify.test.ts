import { ES256KSigner } from "did-jwt";
import { createVerifiablePresentationJwt } from "did-jwt-vc";
import { Resolver } from "did-resolver";
import { Wallet, getBytes } from "ethers";
import { beforeEach, describe, expect, it } from "vitest";
import { issueCredentialJwt, makeSigner, StudentRecord } from "../src/services/credentials";
import type { PresentationRequest } from "../src/services/requests";
import { verifyPresentation, VerifyDeps } from "../src/services/verify";

const ISSUER_PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const issuer = new Wallet(ISSUER_PK);
const issuerDid = `did:ethr:hardhat:${issuer.address}`;

const holder = Wallet.createRandom();
const holderDid = `did:ethr:hardhat:${holder.address}`;

// Stub DID resolution: every did:ethr resolves to its default controller key.
const resolver = new Resolver({
  ethr: async (did: string) => ({
    didResolutionMetadata: {},
    didDocumentMetadata: {},
    didDocument: {
      "@context": ["https://www.w3.org/ns/did/v1"],
      id: did,
      verificationMethod: [{ id: `${did}#controller`, type: "EcdsaSecp256k1RecoveryMethod2020", controller: did, blockchainAccountId: `eip155:31337:${did.split(":").pop()}` }],
      authentication: [`${did}#controller`],
      assertionMethod: [`${did}#controller`],
    },
  }),
});

const student: StudentRecord = { did: holderDid, fullName: "Asha Verma", enrollmentNumber: "EN2021001", program: "B.Tech CS", department: "CSE", admissionYear: 2021, graduationYear: 2025, cgpa: 8.6 };

// A tiny fake chain: which issuers are trusted and which hashes are anchored/revoked.
let trusted: Set<string>;
let records: Map<string, { issuer: string; revoked: boolean }>;
const deps: VerifyDeps = {
  resolver,
  isTrusted: async (a) => trusted.has(a.toLowerCase()),
  getRecord: async (h) => records.get(h) ?? { issuer: "0x0000000000000000000000000000000000000000", revoked: false },
};

function makeRequest(over: Partial<PresentationRequest> = {}): PresentationRequest {
  const id = "req123";
  return {
    id,
    nonce: "abc123nonce",
    audience: `urn:presentation-request:${id}`,
    verifierName: "Acme Corp",
    purpose: "Hiring",
    credentialType: "ANY",
    requestedClaims: [],
    createdAt: Date.now(),
    expiresAt: Date.now() + 5 * 60_000,
    pollToken: "tok",
    used: false,
    status: "pending",
    ...over,
  };
}

async function present(vcJwt: string, req: PresentationRequest, opts: { key?: { privateKey: string }; did?: string; nonce?: string; aud?: string } = {}) {
  const key = opts.key ?? holder;
  return createVerifiablePresentationJwt(
    { vp: { "@context": ["https://www.w3.org/2018/credentials/v1"], type: ["VerifiablePresentation"], verifiableCredential: [vcJwt] }, exp: Math.floor(Date.now() / 1000) + 300 } as any,
    { did: opts.did ?? holderDid, signer: ES256KSigner(getBytes(key.privateKey), true), alg: "ES256K-R" },
    { challenge: opts.nonce ?? req.nonce, domain: opts.aud ?? req.audience }
  );
}

const status = (r: Awaited<ReturnType<typeof verifyPresentation>>, id: string) => r.checks.find((c) => c.id === id)!.status;

let vc: { jwt: string; hash: string };
beforeEach(async () => {
  trusted = new Set([issuer.address.toLowerCase()]);
  const issued = await issueCredentialJwt({ type: "DEGREE", student, issuerDid, signer: makeSigner(ISSUER_PK) });
  vc = issued;
  records = new Map([[issued.hash, { issuer: issuer.address, revoked: false }]]);
});

describe("verifyPresentation", () => {
  it("PASSES a valid presentation with every check green", async () => {
    const req = makeRequest();
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(r.checks.map((c) => c.status)).toEqual(Array(10).fill("pass"));
    expect(r.passed).toBe(true);
    expect(r.reason).toBeNull();
    expect(r.credential?.subject.cgpa).toBe(8.6);
  });

  it("FAILS with reason 'revoked' after the issuer revokes", async () => {
    const req = makeRequest();
    records.set(vc.hash, { issuer: issuer.address, revoked: true });
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(r.passed).toBe(false);
    expect(status(r, "not_revoked")).toBe("fail");
    expect(r.reason).toBe("Credential has been revoked");
  });

  it("FAILS when the issuer is not in the trusted registry (fake issuer)", async () => {
    const req = makeRequest();
    trusted.clear();
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(status(r, "issuer_trusted")).toBe("fail");
    expect(r.passed).toBe(false);
  });

  it("FAILS a credential signed by an attacker pretending to be the university", async () => {
    const req = makeRequest();
    const attacker = Wallet.createRandom();
    // attacker signs but claims the university's DID as issuer
    const forged = await issueCredentialJwt({ type: "DEGREE", student, issuerDid, signer: makeSigner(attacker.privateKey) });
    records.set(forged.hash, { issuer: issuer.address, revoked: false });
    const r = await verifyPresentation(await present(forged.jwt, req), req, deps);
    expect(status(r, "issuer_signature")).toBe("fail");
    expect(r.passed).toBe(false);
  });

  it("FAILS a replayed presentation (request already used)", async () => {
    const req = makeRequest({ used: true });
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(status(r, "nonce_fresh")).toBe("fail");
    expect(r.reason).toBe("Replay or stale request");
  });

  it("FAILS a presentation captured from a different request (wrong nonce)", async () => {
    const req = makeRequest();
    const r = await verifyPresentation(await present(vc.jwt, req, { nonce: "other-nonce" }), req, deps);
    expect(status(r, "nonce_fresh")).toBe("fail");
    expect(r.passed).toBe(false);
  });

  it("FAILS a presentation bound to another request (wrong audience)", async () => {
    const req = makeRequest();
    const r = await verifyPresentation(await present(vc.jwt, req, { aud: "urn:presentation-request:evil" }), req, deps);
    expect(status(r, "holder_signature")).toBe("fail");
  });

  it("FAILS when the request itself has expired", async () => {
    const req = makeRequest({ expiresAt: Date.now() - 1000 });
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(status(r, "nonce_fresh")).toBe("fail");
  });

  it("FAILS an expired credential", async () => {
    const req = makeRequest();
    const old = await issueCredentialJwt({ type: "STUDENT_ID", student, issuerDid, signer: makeSigner(ISSUER_PK), now: new Date(Date.now() - 400 * 86400_000) });
    records.set(old.hash, { issuer: issuer.address, revoked: false });
    const r = await verifyPresentation(await present(old.jwt, req), req, deps);
    expect(status(r, "not_expired")).toBe("fail");
    expect(status(r, "issuer_signature")).toBe("pass"); // signature itself is fine
    expect(r.reason).toBe("Credential has expired");
  });

  it("FAILS when someone else presents the student's credential (stolen device / copied credential)", async () => {
    const req = makeRequest();
    const thief = Wallet.createRandom();
    const thiefDid = `did:ethr:hardhat:${thief.address}`;
    const r = await verifyPresentation(await present(vc.jwt, req, { key: thief, did: thiefDid }), req, deps);
    expect(status(r, "holder_signature")).toBe("pass"); // the thief does control their own DID
    expect(status(r, "holder_binding")).toBe("fail"); // but the credential is not theirs
    expect(r.passed).toBe(false);
  });

  it("FAILS when the presentation claims the holder's DID but is signed with another key", async () => {
    const req = makeRequest();
    const r = await verifyPresentation(await present(vc.jwt, req, { key: Wallet.createRandom() }), req, deps);
    expect(status(r, "holder_signature")).toBe("fail");
  });

  it("FAILS a credential whose hash was never anchored", async () => {
    const req = makeRequest();
    records.clear();
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(status(r, "anchored")).toBe("fail");
    expect(r.passed).toBe(false);
  });

  it("FAILS the wrong credential type", async () => {
    const req = makeRequest({ credentialType: "BonafideCertificateCredential" });
    const r = await verifyPresentation(await present(vc.jwt, req), req, deps);
    expect(status(r, "type_match")).toBe("fail");
  });

  it("handles garbage without throwing", async () => {
    const r = await verifyPresentation("not-a-jwt-at-all-really-not", makeRequest(), deps);
    expect(r.passed).toBe(false);
    expect(r.checks).toHaveLength(10);
  });

  it("reports chain errors as failures instead of crashing", async () => {
    const req = makeRequest();
    const broken: VerifyDeps = { ...deps, getRecord: async () => { throw new Error("rpc down"); }, isTrusted: async () => { throw new Error("rpc down"); } };
    const r = await verifyPresentation(await present(vc.jwt, req), req, broken);
    expect(r.passed).toBe(false);
    expect(status(r, "not_revoked")).toBe("fail");
  });
});
