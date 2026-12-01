import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Network: ${network.name}`);
  console.log(`Deployer (university admin): ${deployer.address}`);

  // Idempotent: if this chain already has our contracts at the recorded addresses, reuse them.
  const dir = path.join(__dirname, "..", "deployments");
  const file = path.join(dir, `${network.name}.json`);
  if (network.name !== "hardhat" && fs.existsSync(file)) {
    const prev = JSON.parse(fs.readFileSync(file, "utf8"));
    const addrs = [prev.EthereumDIDRegistry, prev.TrustedIssuerRegistry, prev.CredentialRevocationRegistry];
    if (addrs.every(Boolean)) {
      const codes = await Promise.all(addrs.map((a: string) => ethers.provider.getCode(a)));
      if (codes.every((c) => c !== "0x")) {
        console.log("Contracts are already deployed on this chain, reusing them:");
        console.log(prev);
        return;
      }
    }
  }

  const didRegistry = await (await ethers.getContractFactory("EthereumDIDRegistry")).deploy();
  await didRegistry.waitForDeployment();

  const issuers = await (await ethers.getContractFactory("TrustedIssuerRegistry")).deploy();
  await issuers.waitForDeployment();

  const revocation = await (await ethers.getContractFactory("CredentialRevocationRegistry")).deploy(await issuers.getAddress());
  await revocation.waitForDeployment();

  // Register the deployer as the university's trusted issuer (demo default).
  // Same label the backend uses (DID_NETWORK): "hardhat" for the local chain, otherwise the network name.
  const didLabel = ["localhost", "hardhat"].includes(network.name) ? "hardhat" : network.name;
  const issuerDid = `did:ethr:${didLabel}:${deployer.address}`;
  await (await issuers.registerIssuer(deployer.address, issuerDid, "Example University")).wait();

  const out = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    deployer: deployer.address,
    issuerDid,
    EthereumDIDRegistry: await didRegistry.getAddress(),
    TrustedIssuerRegistry: await issuers.getAddress(),
    CredentialRevocationRegistry: await revocation.getAddress(),
  };

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2));

  console.log(out);
  console.log(`Saved addresses to ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
