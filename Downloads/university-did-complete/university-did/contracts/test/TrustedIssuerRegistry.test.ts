import { expect } from "chai";
import { ethers } from "hardhat";

describe("TrustedIssuerRegistry", () => {
  async function setup() {
    const [owner, issuer, other] = await ethers.getSigners();
    const reg = await (await ethers.getContractFactory("TrustedIssuerRegistry")).deploy();
    return { reg, owner, issuer, other };
  }

  it("sets deployer as owner", async () => {
    const { reg, owner } = await setup();
    expect(await reg.owner()).to.equal(owner.address);
  });

  it("owner registers an issuer and emits event", async () => {
    const { reg, issuer } = await setup();
    const did = `did:ethr:${issuer.address}`;
    await expect(reg.registerIssuer(issuer.address, did, "Example University"))
      .to.emit(reg, "IssuerRegistered")
      .withArgs(issuer.address, did, "Example University");
    expect(await reg.isTrusted(issuer.address)).to.equal(true);
    expect((await reg.getIssuer(issuer.address)).name).to.equal("Example University");
    expect(await reg.issuerCount()).to.equal(1n);
    expect(await reg.issuerAt(0)).to.equal(issuer.address);
  });

  it("rejects non-owner, zero address and duplicates", async () => {
    const { reg, issuer, other } = await setup();
    await expect(reg.connect(other).registerIssuer(issuer.address, "d", "n")).to.be.revertedWithCustomError(reg, "NotOwner");
    await expect(reg.registerIssuer(ethers.ZeroAddress, "d", "n")).to.be.revertedWithCustomError(reg, "ZeroAddress");
    await reg.registerIssuer(issuer.address, "d", "n");
    await expect(reg.registerIssuer(issuer.address, "d", "n")).to.be.revertedWithCustomError(reg, "AlreadyRegistered");
  });

  it("deactivates and reactivates with events", async () => {
    const { reg, issuer } = await setup();
    await reg.registerIssuer(issuer.address, "d", "n");
    await expect(reg.deactivateIssuer(issuer.address)).to.emit(reg, "IssuerDeactivated").withArgs(issuer.address);
    expect(await reg.isTrusted(issuer.address)).to.equal(false);
    await expect(reg.deactivateIssuer(issuer.address)).to.be.revertedWithCustomError(reg, "AlreadyInState");
    await expect(reg.reactivateIssuer(issuer.address)).to.emit(reg, "IssuerReactivated").withArgs(issuer.address);
    expect(await reg.isTrusted(issuer.address)).to.equal(true);
  });

  it("unknown issuer is untrusted and cannot be deactivated", async () => {
    const { reg, other } = await setup();
    expect(await reg.isTrusted(other.address)).to.equal(false);
    await expect(reg.deactivateIssuer(other.address)).to.be.revertedWithCustomError(reg, "UnknownIssuer");
    await expect(reg.getIssuer(other.address)).to.be.revertedWithCustomError(reg, "UnknownIssuer");
  });

  it("only owner can deactivate; ownership can be transferred", async () => {
    const { reg, owner, issuer, other } = await setup();
    await reg.registerIssuer(issuer.address, "d", "n");
    await expect(reg.connect(other).deactivateIssuer(issuer.address)).to.be.revertedWithCustomError(reg, "NotOwner");
    await expect(reg.transferOwnership(other.address)).to.emit(reg, "OwnershipTransferred").withArgs(owner.address, other.address);
    await expect(reg.deactivateIssuer(issuer.address)).to.be.revertedWithCustomError(reg, "NotOwner");
    await reg.connect(other).deactivateIssuer(issuer.address);
  });
});
