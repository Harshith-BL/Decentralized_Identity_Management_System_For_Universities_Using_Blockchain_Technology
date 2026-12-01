import { Signature, keccak256, recoverAddress, solidityPacked } from "ethers";
import { getChain } from "../chain";
import { HttpError } from "../errors";

/**
 * Key rotation for did:ethr without the user needing any ETH.
 * The EthereumDIDRegistry accepts "signed" owner changes: the current key signs a digest and ANYONE may submit it.
 * Our backend submits it (pays the gas), but it can only do what the key holder signed.
 */

export interface SigParts {
  v: number;
  r: string;
  s: string;
}

/** Exactly the hash the registry's changeOwnerSigned() verifies. Wallet and backend must compute the same value. */
export function rotationDigest(registry: string, nonce: bigint, identity: string, newOwner: string): string {
  return keccak256(solidityPacked(["bytes1", "bytes1", "address", "uint256", "address", "string", "address"], ["0x19", "0x00", registry, nonce, identity, "changeOwner", newOwner]));
}

export async function ownerInfo(identity: string): Promise<{ owner: string; nonce: bigint; registry: string }> {
  const c = getChain();
  const owner: string = await c.didRegistry.identityOwner(identity);
  const nonce: bigint = await c.didRegistry.nonce(owner);
  return { owner, nonce, registry: c.addresses.didRegistry };
}

/** Verifies the signature locally first (saves gas on junk), then submits the transaction. */
export async function relayChangeOwner(identity: string, newOwner: string, sig: SigParts): Promise<string> {
  const { owner, nonce, registry } = await ownerInfo(identity);
  let signer: string;
  try {
    signer = recoverAddress(rotationDigest(registry, nonce, identity, newOwner), Signature.from({ r: sig.r, s: sig.s, v: sig.v as 27 | 28 }));
  } catch {
    throw new HttpError(400, "Invalid signature", "BAD_SIGNATURE");
  }
  if (signer.toLowerCase() !== owner.toLowerCase()) {
    throw new HttpError(400, "Signature is not from the current key of this DID", "BAD_SIGNATURE");
  }
  const tx = await getChain().didRegistry.changeOwnerSigned(identity, sig.v, sig.r, sig.s, newOwner);
  const receipt = await tx.wait();
  return receipt.hash as string;
}
