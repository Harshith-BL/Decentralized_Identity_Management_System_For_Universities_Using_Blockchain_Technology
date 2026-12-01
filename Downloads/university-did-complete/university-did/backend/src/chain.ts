import { Contract, JsonRpcProvider, Network, NonceManager, Wallet } from "ethers";
import { env, loadAddresses, Addresses } from "./config";

const TRUSTED_ABI = [
  "function isTrusted(address issuer) view returns (bool)",
];
const REVOCATION_ABI = [
  "function anchorCredential(bytes32 credentialHash)",
  "function revokeCredential(bytes32 credentialHash)",
  "function isRevoked(bytes32 credentialHash) view returns (bool)",
  "function getRecord(bytes32 credentialHash) view returns (tuple(address issuer, uint64 issuedAt, uint64 revokedAt, bool revoked))",
];

const DID_REGISTRY_ABI = [
  "function identityOwner(address identity) view returns (address)",
  "function nonce(address) view returns (uint256)",
  "function changeOwnerSigned(address identity, uint8 sigV, bytes32 sigR, bytes32 sigS, address newOwner)",
];

export interface Chain {
  provider: JsonRpcProvider;
  signer: NonceManager;
  address: string;
  addresses: Addresses;
  trusted: Contract;
  revocation: Contract;
  didRegistry: Contract;
}

let cached: Chain | null = null;

/** Lazy so that the app (and tests) can start without a running node. */
export function getChain(): Chain {
  if (cached) return cached;
  const provider = new JsonRpcProvider(env.RPC_URL, Network.from(env.CHAIN_ID), {
    staticNetwork: Network.from(env.CHAIN_ID),
  });
  const wallet = new Wallet(env.UNIVERSITY_PRIVATE_KEY, provider);
  const signer = new NonceManager(wallet);
  const addresses = loadAddresses();
  cached = {
    provider,
    signer,
    address: wallet.address,
    addresses,
    trusted: new Contract(addresses.trustedIssuerRegistry, TRUSTED_ABI, provider),
    revocation: new Contract(addresses.revocationRegistry, REVOCATION_ABI, signer),
    didRegistry: new Contract(addresses.didRegistry, DID_REGISTRY_ABI, signer),
  };
  return cached;
}

/** Anchor a credential hash on-chain (called by the trusted issuer = university key). */
export async function anchorOnChain(hash: string): Promise<string> {
  const tx = await getChain().revocation.anchorCredential(hash);
  const receipt = await tx.wait();
  return receipt.hash as string;
}

/** Revoke a previously anchored hash. */
export async function revokeOnChain(hash: string): Promise<string> {
  const tx = await getChain().revocation.revokeCredential(hash);
  const receipt = await tx.wait();
  return receipt.hash as string;
}

export async function chainStatus() {
  try {
    const c = getChain();
    const block = await c.provider.getBlockNumber();
    const issuerTrusted: boolean = await c.trusted.isTrusted(c.address);
    return { connected: true, block, issuerTrusted };
  } catch (e: any) {
    return { connected: false, error: String(e?.shortMessage ?? e?.message ?? e).slice(0, 160) };
  }
}
