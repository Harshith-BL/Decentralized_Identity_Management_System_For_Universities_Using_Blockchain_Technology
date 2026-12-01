import { createApp } from "./app";
import { chainStatus } from "./chain";
import { env } from "./config";
import { issuerDid } from "./services/did";

async function main() {
  const app = createApp();
  app.listen(env.PORT, async () => {
    console.log(`Backend listening on http://localhost:${env.PORT}`);
    console.log(`Issuer DID: ${issuerDid()}`);
    const s = await chainStatus();
    if (!s.connected) console.warn(`WARNING: chain not reachable (${(s as any).error}). Start "npx hardhat node" and deploy first.`);
    else if (!(s as any).issuerTrusted) console.warn("WARNING: university key is not in TrustedIssuerRegistry. Re-run the deploy script.");
    else console.log(`Chain OK (block ${(s as any).block}), issuer is trusted.`);
  });
}

main();
