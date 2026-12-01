import { verifyCredential } from "did-jwt-vc";
import { Resolver } from "did-resolver";
import { Wallet } from "ethers";
import { describe, expect, it } from "vitest";
import { hashCredential, issueCredentialJwt, makeSigner, StudentRecord } from "../src/services/credentials";
import { claimOffer, createOffer } from "../src/services/offers";
import { generateOtp, hashOtp, otpMatches } from "../src/services/otp";

const PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const wallet = new Wallet(PK);
const issuerDid = `did:ethr:hardhat:${wallet.address}`;
const studentDid = `did:ethr:hardhat:${Wallet.createRandom().address}`;

// Stub resolver: returns the DID document that did:ethr would give for a fresh identity.
const resolver = new Resolver({
  ethr: async (did: string) => ({
    didResolutionMetadata: {},
    didDocumentMetadata: {},
    didDocument: {
      "@context": ["https://www.w3.org/ns/did/v1"],
      id: did,
      verificationMethod: [
        {
          id: `${did}#controller`,
          type: "EcdsaSecp256k1RecoveryMethod2020",
          controller: did,
          blockchainAccountId: `eip155:31337:${did.split(":").pop()}`,
        },
      ],
      authentication: [`${did}#controller`],
      assertionMethod: [`${did}#controller`],
    },
  }),
});

const student: StudentRecord = {
  did: studentDid,
  fullName: "Asha Verma",
  enrollmentNumber: "EN2021001",
  program: "B.Tech Computer Science",
  department: "CSE",
  admissionYear: 2021,
  graduationYear: 2025,
  cgpa: 8.6,
};

describe("credential issuance", () => {
  it("creates a VC-JWT that verifies against the issuer DID", async () => {
    const vc = await issueCredentialJwt({ type: "DEGREE", student, issuerDid, signer: makeSigner(PK) });
    const verified = await verifyCredential(vc.jwt, resolver);
    expect(verified.verified).toBe(true);
    expect(verified.issuer).toBe(issuerDid);
    expect(verified.verifiableCredential.credentialSubject.cgpa).toBe(8.6);
    expect(verified.verifiableCredential.credentialSubject.id).toBe(studentDid);
    expect(vc.expiresAt).toBeNull();
  });

  it("hash is deterministic keccak256 of the JWT string", async () => {
    const vc = await issueCredentialJwt({ type: "BONAFIDE", student, issuerDid, signer: makeSigner(PK) });
    expect(vc.hash).toBe(hashCredential(vc.jwt));
    expect(vc.hash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("ID cards and bonafide certificates expire; degrees do not", async () => {
    const id = await issueCredentialJwt({ type: "STUDENT_ID", student, issuerDid, signer: makeSigner(PK) });
    const bf = await issueCredentialJwt({ type: "BONAFIDE", student, issuerDid, signer: makeSigner(PK) });
    expect(id.expiresAt).not.toBeNull();
    expect(bf.expiresAt!.getTime()).toBeLessThan(id.expiresAt!.getTime());
  });

  it("an expired credential fails verification", async () => {
    const past = new Date(Date.now() - 400 * 86400_000);
    const vc = await issueCredentialJwt({ type: "STUDENT_ID", student, issuerDid, signer: makeSigner(PK), now: past });
    await expect(verifyCredential(vc.jwt, resolver)).rejects.toThrow();
  });

  it("a tampered credential fails verification", async () => {
    const vc = await issueCredentialJwt({ type: "DEGREE", student, issuerDid, signer: makeSigner(PK) });
    const [h, p, s] = vc.jwt.split(".");
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    payload.vc.credentialSubject.cgpa = 10;
    const forged = [h, Buffer.from(JSON.stringify(payload)).toString("base64url"), s].join(".");
    await expect(verifyCredential(forged, resolver)).rejects.toThrow();
  });

  it("refuses to issue to a student without a DID", async () => {
    await expect(
      issueCredentialJwt({ type: "DEGREE", student: { ...student, did: null }, issuerDid, signer: makeSigner(PK) })
    ).rejects.toThrow(/no linked DID/);
  });
});

describe("one-time offers", () => {
  it("can be claimed exactly once", () => {
    const { offerId } = createOffer("jwt-value", "cred-1");
    expect(claimOffer(offerId)?.jwt).toBe("jwt-value");
    expect(claimOffer(offerId)).toBeNull();
  });
});

describe("otp", () => {
  it("is 6 digits and verifies only with the right code and context", () => {
    const code = generateOtp();
    expect(code).toMatch(/^\d{6}$/);
    const h = hashOtp(code, "ctx");
    expect(otpMatches(code, "ctx", h)).toBe(true);
    expect(otpMatches(code === "000000" ? "000001" : "000000", "ctx", h)).toBe(false);
    expect(otpMatches(code, "other-ctx", h)).toBe(false);
  });
});

import { linkMessage, signatureProvesDid } from "../src/services/did";

describe("DID ownership proof", () => {
  it("accepts a signature from the DID key and rejects others", async () => {
    const msg = linkMessage(studentDid, "EN2021001", "123456");
    const mine = Wallet.createRandom();
    const did = `did:ethr:hardhat:${mine.address}`;
    const m = linkMessage(did, "EN2021001", "123456");
    const sig = await mine.signMessage(m);
    expect(signatureProvesDid(did, m, sig)).toBe(true);
    // wrong message (different OTP) fails
    expect(signatureProvesDid(did, linkMessage(did, "EN2021001", "654321"), sig)).toBe(false);
    // someone else's key cannot link my DID
    const other = await Wallet.createRandom().signMessage(m);
    expect(signatureProvesDid(did, m, other)).toBe(false);
    expect(signatureProvesDid(did, m, "0xdeadbeef")).toBe(false);
    expect(msg).toContain("EN2021001");
  });
});
