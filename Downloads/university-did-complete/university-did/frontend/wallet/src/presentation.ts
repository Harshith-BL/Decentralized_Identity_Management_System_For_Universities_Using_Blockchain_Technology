import { ES256KSigner, createJWT } from "did-jwt";
import { getBytes } from "ethers";

/**
 * Builds the Verifiable Presentation (a JWT signed by the holder's DID key).
 * `credentialToken` is either a plain VC-JWT or an SD-JWT that already contains only the disclosures to be shown.
 * The key is used here in the browser only; it is never sent anywhere.
 * `nonce` and `audience` bind the presentation to ONE verifier request, so it cannot be replayed elsewhere.
 */
export async function buildPresentation(args: {
  privateKey: string;
  holderDid: string;
  credentialToken: string;
  nonce: string;
  audience: string;
  ttlSeconds?: number;
}): Promise<string> {
  const signer = ES256KSigner(getBytes(args.privateKey), true);
  const payload: any = {
    vp: {
      "@context": ["https://www.w3.org/2018/credentials/v1"],
      type: ["VerifiablePresentation"],
      verifiableCredential: [args.credentialToken],
    },
    nonce: args.nonce,
    aud: args.audience,
    exp: Math.floor(Date.now() / 1000) + (args.ttlSeconds ?? 300),
  };
  return createJWT(payload, { issuer: args.holderDid, signer, alg: "ES256K-R" });
}
