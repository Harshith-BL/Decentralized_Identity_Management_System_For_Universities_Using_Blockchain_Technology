// Full-stack check against a REAL local Hardhat chain with real did:ethr resolution.
// It runs automatically when `npx hardhat node` is up and the contracts are deployed
// (npm run deploy:local in /contracts); otherwise it is skipped.
import { ES256KSigner } from "did-jwt";
import { createVerifiablePresentationJwt } from "did-jwt-vc";
import { Wallet, getBytes } from "ethers";
import { beforeAll, describe, expect, it } from "vitest";

process.env.RPC_URL = process.env.INTEGRATION_RPC_URL ?? "http://127.0.0.1:8545";
delete process.env.DID_REGISTRY_ADDRESS;
delete process.env.TRUSTED_ISSUER_REGISTRY_ADDRESS;
delete process.env.REVOCATION_REGISTRY_ADDRESS;

async function chainReady(): Promise<boolean> {
  try {
    const { getChain } = await import("../src/chain");
    const c = getChain();
    await c.provider.getBlockNumber();
    return await c.trusted.isTrusted(c.address);
  } catch {
    return false;
  }
}

let ready = false;
beforeAll(async () => {
  ready = await chainReady();
});

describe("end-to-end on a real chain", () => {
  it("issue -> anchor -> present -> PASS -> revoke -> FAIL (revoked)", async (ctx) => {
    if (!ready) return ctx.skip();
    const { anchorOnChain, revokeOnChain, getChain } = await import("../src/chain");
    const { issueCredentialJwt, makeSigner } = await import("../src/services/credentials");
    const { createRequest } = await import("../src/services/requests");
    const { chainDeps, verifyPresentation } = await import("../src/services/verify");
    const { issuerDid } = await import("../src/services/did");

    const holder = Wallet.createRandom();
    const holderDid = `did:ethr:hardhat:${holder.address}`;
    const student = { did: holderDid, fullName: "Asha Verma", enrollmentNumber: "EN2021001", program: "B.Tech CS", department: "CSE", admissionYear: 2021, graduationYear: 2025, cgpa: 8.6 };

    const vc = await issueCredentialJwt({ type: "DEGREE", student, issuerDid: issuerDid(), signer: makeSigner(process.env.UNIVERSITY_PRIVATE_KEY!) });
    await anchorOnChain(vc.hash);

    const mkVp = (req: { nonce: string; audience: string }) =>
      createVerifiablePresentationJwt(
        { vp: { "@context": ["https://www.w3.org/2018/credentials/v1"], type: ["VerifiablePresentation"], verifiableCredential: [vc.jwt] }, exp: Math.floor(Date.now() / 1000) + 300 } as any,
        { did: holderDid, signer: ES256KSigner(getBytes(holder.privateKey), true), alg: "ES256K-R" },
        { challenge: req.nonce, domain: req.audience }
      );

    const deps = chainDeps();

    const r1 = createRequest({ verifierName: "Acme", purpose: "Hiring", credentialType: "ANY", requestedClaims: [], ttlMinutes: 5 });
    const ok = await verifyPresentation(await mkVp(r1), r1, deps);
    expect(ok.checks.map((c) => `${c.id}:${c.status}`)).toEqual([
      "issuer_signature:pass", "issuer_trusted:pass", "holder_signature:pass", "holder_binding:pass", "nonce_fresh:pass",
      "not_expired:pass", "anchored:pass", "not_revoked:pass", "type_match:pass", "claims_satisfied:pass",
    ]);
    expect(ok.passed).toBe(true);

    await revokeOnChain(vc.hash);
    const r2 = createRequest({ verifierName: "Acme", purpose: "Hiring", credentialType: "ANY", requestedClaims: [], ttlMinutes: 5 });
    const bad = await verifyPresentation(await mkVp(r2), r2, deps);
    expect(bad.passed).toBe(false);
    expect(bad.reason).toBe("Credential has been revoked");
    expect(bad.checks.find((c) => c.id === "issuer_signature")!.status).toBe("pass");

    // an unanchored credential from the same (trusted) key is also rejected
    const rogue = await issueCredentialJwt({ type: "DEGREE", student, issuerDid: issuerDid(), signer: makeSigner(process.env.UNIVERSITY_PRIVATE_KEY!) });
    const r3 = createRequest({ verifierName: "Acme", purpose: "Hiring", credentialType: "ANY", requestedClaims: [], ttlMinutes: 5 });
    const vp3 = await createVerifiablePresentationJwt(
      { vp: { "@context": ["https://www.w3.org/2018/credentials/v1"], type: ["VerifiablePresentation"], verifiableCredential: [rogue.jwt] }, exp: Math.floor(Date.now() / 1000) + 300 } as any,
      { did: holderDid, signer: ES256KSigner(getBytes(holder.privateKey), true), alg: "ES256K-R" },
      { challenge: r3.nonce, domain: r3.audience }
    );
    const unanchored = await verifyPresentation(vp3, r3, deps);
    expect(unanchored.checks.find((c) => c.id === "anchored")!.status).toBe("fail");
    void getChain;
  });

  it("gasless key rotation: old key rejected, new key accepted, credentials keep working", async (ctx) => {
    if (!ready) return ctx.skip();
    const { getChain, anchorOnChain } = await import("../src/chain");
    const { issueSdJwtCredential, makeSigner } = await import("../src/services/credentials");
    const { createRequest } = await import("../src/services/requests");
    const { chainDeps, verifyPresentation } = await import("../src/services/verify");
    const { issuerDid } = await import("../src/services/did");
    const { ownerInfo, relayChangeOwner, rotationDigest } = await import("../src/services/rotation");
    const { SigningKey } = await import("ethers");
    const { createJWT } = await import("did-jwt");

    // A student identity with NO ETH at all (the wallet never needs any).
    const oldKey = Wallet.createRandom();
    const newKey = Wallet.createRandom();
    const identity = oldKey.address;
    const did = `did:ethr:hardhat:${identity}`;
    const student = { did, fullName: "Asha Verma", enrollmentNumber: "EN2021001", program: "B.Tech CS", department: "CSE", admissionYear: 2021, graduationYear: 2025, cgpa: 8.6 };
    const cred = await issueSdJwtCredential({ type: "DEGREE", student, issuerDid: issuerDid(), signer: makeSigner(process.env.UNIVERSITY_PRIVATE_KEY!) });
    await anchorOnChain(cred.hash);

    const present = (key: { privateKey: string }, req: { nonce: string; audience: string }) =>
      createJWT(
        { vp: { "@context": ["https://www.w3.org/2018/credentials/v1"], type: ["VerifiablePresentation"], verifiableCredential: [cred.jwt] }, nonce: req.nonce, aud: req.audience, exp: Math.floor(Date.now() / 1000) + 300 } as any,
        { issuer: did, signer: ES256KSigner(getBytes(key.privateKey), true), alg: "ES256K-R" }
      );
    const deps = chainDeps();
    const mk = () => createRequest({ verifierName: "Acme", purpose: "Hiring", credentialType: "ANY", requestedClaims: [], ttlMinutes: 5 });

    // before rotation the original key works
    const r0 = mk();
    expect((await verifyPresentation(await present(oldKey, r0), r0, deps)).passed).toBe(true);

    // wallet side: sign the rotation digest with the CURRENT key (no gas needed)
    const info = await ownerInfo(identity);
    expect(info.owner).toBe(oldKey.address);
    const sig = new SigningKey(oldKey.privateKey).sign(rotationDigest(info.registry, info.nonce, identity, newKey.address));
    // a stranger's signature is refused before any gas is spent
    const stranger = new SigningKey(Wallet.createRandom().privateKey).sign(rotationDigest(info.registry, info.nonce, identity, newKey.address));
    await expect(relayChangeOwner(identity, newKey.address, { v: stranger.v, r: stranger.r, s: stranger.s })).rejects.toThrow(/current key/);
    // the real one goes through
    await relayChangeOwner(identity, newKey.address, { v: sig.v, r: sig.r, s: sig.s });
    expect((await ownerInfo(identity)).owner).toBe(newKey.address);

    // after rotation: same DID, same credential, but only the NEW key can present it
    const r1 = mk();
    const withOld = await verifyPresentation(await present(oldKey, r1), r1, deps);
    expect(withOld.checks.find((c) => c.id === "holder_signature")!.status).toBe("fail");
    expect(withOld.passed).toBe(false);
    const r2 = mk();
    const withNew = await verifyPresentation(await present(newKey, r2), r2, deps);
    expect(withNew.checks.map((c) => c.status)).toEqual(Array(10).fill("pass"));
    void getChain;
  });
});
