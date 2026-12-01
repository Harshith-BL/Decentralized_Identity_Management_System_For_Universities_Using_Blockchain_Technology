import { expect } from "chai";
import { ethers } from "hardhat";

// Sanity checks that the standard did:ethr registry works in our setup,
// including the key-rotation flow used by wallet recovery (Phase 6).
describe("EthereumDIDRegistry (standard did:ethr)", () => {
  async function setup() {
    const [student, newKey, stranger] = await ethers.getSigners();
    const reg = await (await ethers.getContractFactory("EthereumDIDRegistry")).deploy();
    return { reg, student, newKey, stranger };
  }

  it("a new identity is owned by itself", async () => {
    const { reg, student } = await setup();
    expect(await reg.identityOwner(student.address)).to.equal(student.address);
  });

  it("owner can rotate to a new key (recovery)", async () => {
    const { reg, student, newKey } = await setup();
    await expect(reg.connect(student).changeOwner(student.address, newKey.address)).to.emit(reg, "DIDOwnerChanged");
    expect(await reg.identityOwner(student.address)).to.equal(newKey.address);
  });

  it("a stranger cannot change the owner", async () => {
    const { reg, student, stranger } = await setup();
    await expect(reg.connect(stranger).changeOwner(student.address, stranger.address)).to.be.reverted;
  });

  it("owner can add an attribute and a delegate", async () => {
    const { reg, student, newKey } = await setup();
    const name = ethers.encodeBytes32String("did/svc/Wallet");
    await expect(reg.connect(student).setAttribute(student.address, name, ethers.toUtf8Bytes("https://wallet.local"), 86400))
      .to.emit(reg, "DIDAttributeChanged");
    const type = ethers.encodeBytes32String("sigAuth");
    await reg.connect(student).addDelegate(student.address, type, newKey.address, 86400);
    expect(await reg.validDelegate(student.address, type, newKey.address)).to.equal(true);
  });
});
