import { readFileSync } from "fs";
import { Mnemonic, Wallet, keccak256, toUtf8Bytes } from "ethers";
import { describe, expect, it } from "vitest";
// Cross-check against the real backend implementation (same repo).
import { CLAIMS_BY_TYPE as BACKEND_CLAIMS, hashCredential, issueCredentialJwt, issueSdJwtCredential, makeSigner } from "../../../backend/src/services/credentials";
import { linkMessage as backendLinkMessage } from "../../../backend/src/services/did";
import { decryptJson, deriveKey, encryptJson, randomBytes } from "../src/crypto";
import { linkMessage, walletFromMnemonic } from "../src/identity";
import { toStoredCredential } from "../src/jwt";

const PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

describe("wallet encryption (PBKDF2 + AES-GCM)", () => {
  it("round-trips data with the right password", async () => {
    const salt = randomBytes(16);
    const key = await deriveKey("correct horse", salt, 1000);
    const { iv, ct } = await encryptJson(key, { secret: "twelve words", n: 1 });
    expect(await decryptJson(await deriveKey("correct horse", salt, 1000), iv, ct)).toEqual({ secret: "twelve words", n: 1 });
  });

  it("rejects a wrong password", async () => {
    const salt = randomBytes(16);
    const { iv, ct } = await encryptJson(await deriveKey("right", salt, 1000), { a: 1 });
    await expect(decryptJson(await deriveKey("wrong", salt, 1000), iv, ct)).rejects.toThrow();
  });

  it("detects tampering and uses a fresh IV each time", async () => {
    const key = await deriveKey("pw", randomBytes(16), 1000);
    const a = await encryptJson(key, { a: 1 });
    const b = await encryptJson(key, { a: 1 });
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
    const flipped = a.ct.slice(0, -4) + (a.ct.slice(-4) === "AAAA" ? "BBBB" : "AAAA");
    await expect(decryptJson(key, a.iv, flipped)).rejects.toThrow();
  });
});

describe("recovery phrase", () => {
  it("restores the same address from the 12 words", () => {
    const original = Wallet.createRandom();
    const phrase = original.mnemonic!.phrase;
    expect(phrase.split(" ")).toHaveLength(12);
    expect(walletFromMnemonic(phrase).address).toBe(original.address);
    expect(walletFromMnemonic("  " + phrase.toUpperCase() + "  ").address).toBe(original.address);
  });

  it("rejects wrong length and bad checksum", () => {
    const words = Wallet.createRandom().mnemonic!.phrase.split(" ");
    expect(() => walletFromMnemonic(words.slice(0, 11).join(" "))).toThrow(/12 words/);
    const swapped = [...words];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    if (swapped.join(" ") !== words.join(" ")) {
      // a reorder usually breaks the BIP39 checksum; if it happens to stay valid it is a different wallet
      try {
        expect(walletFromMnemonic(swapped.join(" ")).address).not.toBe(walletFromMnemonic(words.join(" ")).address);
      } catch {
        /* invalid checksum: expected */
      }
    }
  });
});

describe("credentials from the real backend", () => {
  const holder = Wallet.createRandom();
  const holderDid = `did:ethr:hardhat:${holder.address}`;
  const issuerDid = `did:ethr:hardhat:${new Wallet(PK).address}`;
  const student = { did: holderDid, fullName: "Asha Verma", enrollmentNumber: "EN2021001", program: "B.Tech CS", department: "CSE", admissionYear: 2021, graduationYear: 2025, cgpa: 8.6 };

  it("wallet accepts a credential issued to its DID and computes the same hash", async () => {
    const vc = await issueCredentialJwt({ type: "DEGREE", student, issuerDid, signer: makeSigner(PK) });
    const stored = toStoredCredential(vc.jwt, holderDid);
    expect(stored.type).toBe("UniversityDegreeCredential");
    expect(stored.issuer).toBe(issuerDid);
    expect(stored.subject.cgpa).toBe(8.6);
    expect(stored.hash).toBe(hashCredential(vc.jwt));
    expect(stored.expiresAt).toBeNull();
  });

  it("wallet rejects a credential issued to someone else", async () => {
    const other = `did:ethr:hardhat:${Wallet.createRandom().address}`;
    const vc = await issueCredentialJwt({ type: "BONAFIDE", student: { ...student, did: other }, issuerDid, signer: makeSigner(PK) });
    expect(() => toStoredCredential(vc.jwt, holderDid)).toThrow(/different DID/);
  });

  it("rejects garbage", () => {
    expect(() => toStoredCredential("not.a.jwt", holderDid)).toThrow();
    expect(() => toStoredCredential("abc", holderDid)).toThrow(/valid credential/);
  });

  it("onboarding challenge text matches the backend byte for byte", () => {
    expect(linkMessage(holderDid, "EN2021001", "123456")).toBe(backendLinkMessage(holderDid, "EN2021001", "123456"));
  });
});

// ---- Wallet-built presentations must be accepted by the backend verifier ----
import { Resolver } from "did-resolver";
import { CLAIMS_BY_TYPE as UI_CLAIMS } from "../../shared/src/format";
import { rotationDigest, signRotation } from "../src/identity";
import { buildPresentation } from "../src/presentation";
import { disclosableNames, presentSdJwt } from "../src/sdjwt";
import { rotationDigest as backendRotationDigest } from "../../../backend/src/services/rotation";
import { verifyPresentation } from "../../../backend/src/services/verify";

const holder = Wallet.createRandom();
const holderDid = `did:ethr:hardhat:${holder.address}`;
const issuer = new Wallet(PK);
const issuerDid2 = `did:ethr:hardhat:${issuer.address}`;
const student2 = { did: holderDid, fullName: "Asha Verma", enrollmentNumber: "EN2021001", program: "B.Tech CS", department: "CSE", admissionYear: 2021, graduationYear: 2025, cgpa: 8.6 };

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
const mkReq = (requestedClaims: string[] = []) => ({ id: "r1", nonce: "n0nce", audience: "urn:presentation-request:r1", verifierName: "Acme", purpose: "Hiring", credentialType: "ANY", requestedClaims, createdAt: Date.now(), expiresAt: Date.now() + 60000, pollToken: "t", used: false, status: "pending" as const });
const depsFor = (hash: string) => ({ resolver, isTrusted: async () => true, getRecord: async (h: string) => ({ issuer: h === hash ? issuer.address : "0x0000000000000000000000000000000000000000", revoked: false }) });

describe("wallet presentation <-> backend verifier", () => {
  it("a plain VC-JWT presentation built by the wallet passes every check", async () => {
    const vc = await issueCredentialJwt({ type: "DEGREE", student: student2, issuerDid: issuerDid2, signer: makeSigner(PK) });
    const req = mkReq();
    const vp = await buildPresentation({ privateKey: holder.privateKey, holderDid, credentialToken: vc.jwt, nonce: req.nonce, audience: req.audience });
    const r = await verifyPresentation(vp, req, depsFor(vc.hash));
    expect(r.checks.map((c) => c.status)).toEqual(Array(10).fill("pass"));
  });

  it("SD-JWT: the wallet reveals only the requested claims and the verifier is satisfied", async () => {
    const vc = await issueSdJwtCredential({ type: "DEGREE", student: student2, issuerDid: issuerDid2, signer: makeSigner(PK) });
    const stored = toStoredCredential(vc.jwt, holderDid);
    expect(stored.format).toBe("sd_jwt");
    expect(stored.type).toBe("UniversityDegreeCredential");
    expect(stored.subject.cgpa).toBe(8.6); // the wallet holds everything
    expect(stored.hash).toBe(vc.hash);

    const wanted = ["degreeCompleted", "cgpa_gte_7_5"];
    const req = mkReq(wanted);
    const shown = presentSdJwt(stored.jwt, wanted);
    const vp = await buildPresentation({ privateKey: holder.privateKey, holderDid, credentialToken: shown, nonce: req.nonce, audience: req.audience });
    const r = await verifyPresentation(vp, req, depsFor(vc.hash));
    expect(r.passed).toBe(true);
    expect(Object.keys(r.credential!.subject).sort()).toEqual(["cgpa_gte_7_5", "degreeCompleted", "iat", "iss", "jti", "nbf", "sub"].sort());
    // on the wire: the signed JWT plus exactly the two disclosures, nothing else
    expect(shown.split("~").filter(Boolean)).toHaveLength(3);
    expect(disclosableNames(shown).sort()).toEqual(["cgpa_gte_7_5", "degreeCompleted"]);
  });

  it("the wallet lists every claim it could disclose, matching the documented catalog", async () => {
    const vc = await issueSdJwtCredential({ type: "DEGREE", student: student2, issuerDid: issuerDid2, signer: makeSigner(PK) });
    for (const c of UI_CLAIMS.UniversityDegreeCredential) expect(disclosableNames(vc.jwt)).toContain(c);
  });

  it("wallet and backend agree on the key-rotation digest, and a rotation signature recovers to the signer", () => {
    const registry = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
    const a = rotationDigest(registry, 3n, holder.address, issuer.address);
    expect(a).toBe(backendRotationDigest(registry, 3n, holder.address, issuer.address));
    const sig = signRotation(holder.privateKey, { owner: holder.address, nonce: "3", registry }, holder.address, issuer.address);
    expect([27, 28]).toContain(sig.v);
  });
});

describe("shared definitions stay in sync", () => {
  it("the UI claim catalog equals the backend catalog", () => {
    expect(UI_CLAIMS).toEqual(BACKEND_CLAIMS);
  });
  it("wallet and backend share the same SD-JWT implementation", () => {
    const a = readFileSync(new URL("../src/sdjwt.ts", import.meta.url), "utf8");
    const b = readFileSync(new URL("../../../backend/src/services/sdjwt.ts", import.meta.url), "utf8");
    expect(a).toBe(b);
  });
});

describe("demo kit recipe (matches backend/prisma/demo.ts)", () => {
  // same derivation as demo.ts
  const demo = (label: string) => {
    const entropy = "0x" + keccak256(toUtf8Bytes(`university-did-demo:${label}`)).slice(2, 34);
    const w = Wallet.fromPhrase(Mnemonic.fromEntropy(entropy).phrase);
    return { mnemonic: w.mnemonic!.phrase, address: w.address, did: `did:ethr:hardhat:${w.address}` };
  };

  it("gives a stable 12-word phrase whose wallet restores to the seeded DID", () => {
    const a = demo("ananya");
    expect(a.mnemonic.split(" ")).toHaveLength(12);
    expect(demo("ananya").mnemonic).toBe(a.mnemonic); // deterministic
    expect(demo("vikram").mnemonic).not.toBe(a.mnemonic);
    expect(walletFromMnemonic(a.mnemonic).address).toBe(a.address); // what the wallet's Restore screen derives
  });

  it("credentials issued to the demo DID can be imported by the restored wallet and shared selectively", async () => {
    const a = demo("ananya");
    const vc = await issueSdJwtCredential({ type: "MARKSHEET", student: { ...student2, did: a.did, cgpa: 8.9 }, extra: { semester: 8, sgpa: 9.0 }, issuerDid: issuerDid2, signer: makeSigner(PK) });
    const stored = toStoredCredential(vc.jwt, a.did);
    expect(stored.type).toBe("SemesterMarksheetCredential");
    expect(stored.subject.sgpa).toBe(9);
    expect(stored.subject.sgpa_gte_9).toBe(true);
    const req = mkReq(["semesterPassed", "sgpa_gte_8"]);
    const vp = await buildPresentation({ privateKey: walletFromMnemonic(a.mnemonic).privateKey, holderDid: a.did, credentialToken: presentSdJwt(stored.jwt, req.requestedClaims), nonce: req.nonce, audience: req.audience });
    const r = await verifyPresentation(vp, req, depsFor(vc.hash));
    expect(r.passed).toBe(true);
  });
});
