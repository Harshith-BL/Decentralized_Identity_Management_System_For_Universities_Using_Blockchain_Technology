import { expect } from "chai";
import { ethers } from "hardhat";

describe("CredentialRevocationRegistry", () => {
  const hash = ethers.keccak256(ethers.toUtf8Bytes("eyJ...sample.jwt"));

  async function setup() {
    const [owner, issuer, rogue] = await ethers.getSigners();
    const issuers = await (await ethers.getContractFactory("TrustedIssuerRegistry")).deploy();
    await issuers.registerIssuer(issuer.address, `did:ethr:${issuer.address}`, "Example University");
    const rev = await (await ethers.getContractFactory("CredentialRevocationRegistry")).deploy(await issuers.getAddress());
    return { issuers, rev, owner, issuer, rogue };
  }

  it("trusted issuer anchors a hash", async () => {
    const { rev, issuer } = await setup();
    await expect(rev.connect(issuer).anchorCredential(hash)).to.emit(rev, "CredentialAnchored").withArgs(hash, issuer.address);
    const rec = await rev.getRecord(hash);
    expect(rec.issuer).to.equal(issuer.address);
    expect(rec.revoked).to.equal(false);
    expect(await rev.isRevoked(hash)).to.equal(false);
  });

  it("untrusted account cannot anchor; zero and duplicate hashes rejected", async () => {
    const { rev, issuer, rogue } = await setup();
    await expect(rev.connect(rogue).anchorCredential(hash)).to.be.revertedWithCustomError(rev, "IssuerNotTrusted");
    await expect(rev.connect(issuer).anchorCredential(ethers.ZeroHash)).to.be.revertedWithCustomError(rev, "ZeroHash");
    await rev.connect(issuer).anchorCredential(hash);
    await expect(rev.connect(issuer).anchorCredential(hash)).to.be.revertedWithCustomError(rev, "AlreadyAnchored");
  });

  it("only the issuing account can revoke", async () => {
    const { rev, issuer, rogue } = await setup();
    await rev.connect(issuer).anchorCredential(hash);
    await expect(rev.connect(rogue).revokeCredential(hash)).to.be.revertedWithCustomError(rev, "NotCredentialIssuer");
    await expect(rev.connect(issuer).revokeCredential(hash)).to.emit(rev, "CredentialRevoked");
    expect(await rev.isRevoked(hash)).to.equal(true);
    expect((await rev.getRecord(hash)).revokedAt).to.be.greaterThan(0n);
  });

  it("cannot revoke unknown or already revoked credentials", async () => {
    const { rev, issuer } = await setup();
    await expect(rev.connect(issuer).revokeCredential(hash)).to.be.revertedWithCustomError(rev, "UnknownCredential");
    await rev.connect(issuer).anchorCredential(hash);
    await rev.connect(issuer).revokeCredential(hash);
    await expect(rev.connect(issuer).revokeCredential(hash)).to.be.revertedWithCustomError(rev, "AlreadyRevoked");
  });

  it("a deactivated issuer cannot anchor new credentials but can still revoke old ones", async () => {
    const { issuers, rev, issuer } = await setup();
    await rev.connect(issuer).anchorCredential(hash);
    await issuers.deactivateIssuer(issuer.address);
    await expect(rev.connect(issuer).anchorCredential(ethers.keccak256("0x01"))).to.be.revertedWithCustomError(rev, "IssuerNotTrusted");
    await rev.connect(issuer).revokeCredential(hash);
    expect(await rev.isRevoked(hash)).to.equal(true);
  });
});
