import { ES256KSigner, createJWT, decodeJWT } from "did-jwt";
import { Resolver } from "did-resolver";
import { Wallet, getBytes } from "ethers";
import { beforeEach, describe, expect, it } from "vitest";
import { issueSdJwtCredential, makeSigner, StudentRecord, thresholdClaim, CLAIMS_BY_TYPE } from "../src/services/credentials";
import type { PresentationRequest } from "../src/services/requests";
import { createDisclosures, decodeDisclosure, digestOf, disclosableNames, presentSdJwt, resolveClaims, splitSdJwt, serializeSdJwt } from "../src/services/sdjwt";
import { verifyPresentation, VerifyDeps } from "../src/services/verify";

const PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const issuer = new Wallet(PK);
const issuerDid = `did:ethr:hardhat:${issuer.address}`;
const holder = Wallet.createRandom();
const holderDid = `did:ethr:hardhat:${holder.address}`;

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

let records: Map<string, { issuer: string; revoked: boolean }>;
const deps: VerifyDeps = {
  resolver,
  isTrusted: async () => true,
  getRecord: async (h) => records.get(h) ?? { issuer: "0x0000000000000000000000000000000000000000", revoked: false },
};

const mkReq = (requestedClaims: string[], credentialType = "UniversityDegreeCredential"): PresentationRequest => ({
  id: "r1", nonce: "n1", audience: "urn:presentation-request:r1", verifierName: "Acme", purpose: "Hiring", credentialType, requestedClaims,
  createdAt: Date.now(), expiresAt: Date.now() + 60000, pollToken: "t", used: false, status: "pending",
});

// Same shape the wallet builds: a holder-signed JWT carrying the nonce and audience.
const signVp = (token: string, req: PresentationRequest, did: string, key: { privateKey: string }) =>
  createJWT(
    { vp: { "@context": ["https://www.w3.org/2018/credentials/v1"], type: ["VerifiablePresentation"], verifiableCredential: [token] }, nonce: req.nonce, aud: req.audience, exp: Math.floor(Date.now() / 1000) + 300 } as any,
    { issuer: did, signer: ES256KSigner(getBytes(key.privateKey), true), alg: "ES256K-R" }
  );
const mkVp = (token: string, req: PresentationRequest) => signVp(token, req, holderDid, holder);

const st = (r: Awaited<ReturnType<typeof verifyPresentation>>, id: string) => r.checks.find((c) => c.id === id)!.status;

let full: { jwt: string; hash: string };
beforeEach(async () => {
  full = await issueSdJwtCredential({ type: "DEGREE", student, issuerDid, signer: makeSigner(PK) });
  records = new Map([[full.hash, { issuer: issuer.address, revoked: false }]]);
});

describe("SD-JWT primitives", () => {
  it("hides claims behind digests and reveals them only through matching disclosures", () => {
    const { visible, sd, disclosures } = createDisclosures({ a: 1, b: "two", c: true }, ["b", "c"], 2);
    expect(visible).toEqual({ a: 1 });
    expect(disclosures).toHaveLength(2);
    expect(sd).toHaveLength(4); // 2 real + 2 decoys
    const payload = { ...visible, _sd: sd, _sd_alg: "sha-256" };
    expect(resolveClaims(payload, disclosures).claims).toEqual({ a: 1, b: "two", c: true });
    expect(resolveClaims(payload, [disclosures[0]]).claims).toHaveProperty("a");
  });

  it("rejects altered, foreign and duplicated disclosures", () => {
    const { visible, sd, disclosures } = createDisclosures({ x: 1 }, ["x"]);
    const payload = { ...visible, _sd: sd, _sd_alg: "sha-256" };
    const [salt, name] = [decodeDisclosure(disclosures[0]).salt, "x"];
    const forged = Buffer.from(JSON.stringify([salt, name, 999])).toString("base64url");
    expect(() => resolveClaims(payload, [forged])).toThrow(/does not belong/);
    expect(() => resolveClaims(payload, [disclosures[0], disclosures[0]])).toThrow(/Duplicate/);
    expect(digestOf(disclosures[0])).toBe(sd.find((d) => d === digestOf(disclosures[0])));
  });
});

describe("SD-JWT credential", () => {
  it("keeps personal data out of the signed payload", () => {
    const payload = decodeJWT(splitSdJwt(full.jwt).jwt).payload as any;
    const text = JSON.stringify(payload);
    expect(text).not.toContain("Asha");
    expect(text).not.toContain("EN2021001");
    expect(payload.cgpa).toBeUndefined();
    expect(payload.vct).toBe("UniversityDegreeCredential");
    expect(payload.sub).toBe(holderDid);
  });

  it("holder can disclose a threshold claim without the exact CGPA", async () => {
    const req = mkReq(["degreeCompleted", thresholdClaim("cgpa", 7.5)]);
    const shown = presentSdJwt(full.jwt, ["degreeCompleted", "cgpa_gte_7_5"]);
    const r = await verifyPresentation(await mkVp(shown, req), req, deps);
    expect(r.passed).toBe(true);
    expect(r.credential!.subject.degreeCompleted).toBe(true);
    expect(r.credential!.subject.cgpa_gte_7_5).toBe(true);
    // the exact marks and identity stay hidden
    expect(r.credential!.subject).not.toHaveProperty("cgpa");
    expect(r.credential!.subject).not.toHaveProperty("fullName");
    expect(JSON.stringify(shown)).not.toContain("8.6");
  });

  it("anchoring and revocation use the same hash whatever is disclosed", async () => {
    const req = mkReq([]);
    const a = await verifyPresentation(await mkVp(presentSdJwt(full.jwt, []), req), req, deps);
    expect(a.credential!.hash).toBe(full.hash);
    records.set(full.hash, { issuer: issuer.address, revoked: true });
    const req2 = mkReq([]);
    const b = await verifyPresentation(await mkVp(presentSdJwt(full.jwt, ["cgpa"]), req2), req2, deps);
    expect(b.reason).toBe("Credential has been revoked");
  });

  it("FAILS when the holder withholds a claim the verifier asked for", async () => {
    const req = mkReq(["cgpa"]);
    const r = await verifyPresentation(await mkVp(presentSdJwt(full.jwt, ["degreeCompleted"]), req), req, deps);
    expect(st(r, "claims_satisfied")).toBe("fail");
    expect(r.passed).toBe(false);
    expect(r.checks.find((c) => c.id === "claims_satisfied")!.detail).toContain("cgpa");
  });

  it("FAILS when the threshold is not met (CGPA 7.2 asked to be at least 8)", async () => {
    const low = await issueSdJwtCredential({ type: "DEGREE", student: { ...student, cgpa: 7.2 }, issuerDid, signer: makeSigner(PK) });
    records.set(low.hash, { issuer: issuer.address, revoked: false });
    const req = mkReq([thresholdClaim("cgpa", 8)]);
    const r = await verifyPresentation(await mkVp(presentSdJwt(low.jwt, ["cgpa_gte_8"]), req), req, deps);
    expect(st(r, "claims_satisfied")).toBe("fail");
    expect(r.checks.find((c) => c.id === "claims_satisfied")!.detail).toContain("Requirement not met");
    // while 7.0 IS met
    const req2 = mkReq([thresholdClaim("cgpa", 7)]);
    const ok = await verifyPresentation(await mkVp(presentSdJwt(low.jwt, ["cgpa_gte_7"]), req2), req2, deps);
    expect(ok.passed).toBe(true);
  });

  it("FAILS if the holder edits a disclosed value (tries to claim a higher threshold)", async () => {
    const low = await issueSdJwtCredential({ type: "DEGREE", student: { ...student, cgpa: 7.2 }, issuerDid, signer: makeSigner(PK) });
    records.set(low.hash, { issuer: issuer.address, revoked: false });
    const { jwt } = splitSdJwt(low.jwt);
    const honest = splitSdJwt(presentSdJwt(low.jwt, ["cgpa_gte_8"])).disclosures[0];
    const d = decodeDisclosure(honest);
    expect(d.value).toBe(false);
    const forged = Buffer.from(JSON.stringify([d.salt, d.name, true])).toString("base64url");
    const req = mkReq([thresholdClaim("cgpa", 8)]);
    const r = await verifyPresentation(await mkVp(serializeSdJwt(jwt, [forged]), req), req, deps);
    expect(st(r, "issuer_signature")).toBe("fail");
    expect(r.passed).toBe(false);
  });

  it("FAILS a disclosure copied from a different credential", async () => {
    const other = await issueSdJwtCredential({ type: "DEGREE", student: { ...student, cgpa: 9.5 }, issuerDid, signer: makeSigner(PK) });
    const foreign = splitSdJwt(presentSdJwt(other.jwt, ["cgpa_gte_9"])).disclosures[0];
    const req = mkReq([thresholdClaim("cgpa", 9)]);
    const mixed = serializeSdJwt(splitSdJwt(full.jwt).jwt, [foreign]); // base credential has CGPA 8.6
    const r = await verifyPresentation(await mkVp(mixed, req), req, deps);
    expect(st(r, "issuer_signature")).toBe("fail");
  });

  it("still verifies the stolen-credential and replay cases for SD-JWT", async () => {
    const thief = Wallet.createRandom();
    const req = mkReq([]);
    const vp = await signVp(full.jwt, req, `did:ethr:hardhat:${thief.address}`, thief);
    const r = await verifyPresentation(vp, req, deps);
    expect(st(r, "holder_binding")).toBe("fail");
    const used = { ...req, used: true };
    const r2 = await verifyPresentation(await mkVp(full.jwt, used), used, deps);
    expect(st(r2, "nonce_fresh")).toBe("fail");
  });

  it("lists everything the holder could disclose and uses the documented claim catalog", () => {
    const names = disclosableNames(full.jwt);
    for (const c of CLAIMS_BY_TYPE.UniversityDegreeCredential) expect(names).toContain(c);
  });
});
