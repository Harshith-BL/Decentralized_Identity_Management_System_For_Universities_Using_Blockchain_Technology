# Viva question and answer sheet

Short answers you can say out loud, with the follow-up an examiner is likely to ask.

## The big picture

**1. What problem does this project solve?**
Paper and PDF certificates are easy to forge, and verifying them means contacting the university, which then learns where each student applies. Here the student holds a signed credential, an employer verifies it instantly, and the university is not involved at verification time.

**2. Why do you need a blockchain? Could a normal database do it?**
A database run by the university would work, but every verifier would have to trust and call that one server, which also sees every check. The blockchain gives three things without a central gatekeeper: a public, tamper-evident list of **trusted issuers**, a public **revocation** status anyone can read, and the **DID registry** for keys. It is deliberately used only for those, not for data.
*Follow-up: "So is the blockchain essential?"* Honest answer: for a single university a signed-credential system with a public revocation list could work. The chain becomes valuable when many universities and many employers need a shared, neutral source of truth.

**3. Why is personal data kept off-chain?**
A blockchain is public and permanent. Putting names or marks on it would leak them forever and conflict with the right to erasure. Only a hash goes on chain, and a hash alone reveals nothing about the content.

**4. If only a hash is on-chain, how does a verifier trust the data?**
The data comes in the credential itself, signed by the university's DID key. The verifier checks that signature, checks the issuer is in the registry, and checks that the credential's hash was anchored by that issuer and is not revoked.

## Revocation

**5. How does revocation work?**
At issuance the university anchors the credential's hash. To revoke, the same account calls `revokeCredential(hash)`, which sets a flag and timestamp. Every verification reads that flag, so the next check fails with "revoked". Only the issuing account can revoke (tested).

**6. Why anchor at issuance instead of just revoking when needed?**
Binding the hash to its issuer at issuance stops a stranger from "pre-revoking" a hash they do not own.

**7. What if the university's signing key is stolen?**
The owner deactivates that issuer in the TrustedIssuerRegistry, so verifiers stop trusting it immediately, then registers a new key and re-issues. Today the key sits in an environment variable. In production it belongs in an HSM or key vault with multi-signature control.

## Identity and keys

**8. What is a DID and why did:ethr?**
A decentralized identifier is an identity the holder controls, not an account on someone's server. `did:ethr` is a standard where the identity is an Ethereum address and the registry contract tells you which key currently controls it. It gives key rotation and resolution with well-tested standard code.

**9. How does a verifier know the person presenting is the owner?**
The presentation is signed with the DID's private key, and the credential's subject must equal that DID. A copied credential fails the holder-binding check, and a forged signature fails the holder-signature check.

**10. What happens if the student loses their phone?**
They restore from the 12-word BIP39 phrase on a new device and get the same key and DID back. If the phrase is also lost, they re-link a new wallet using the email OTP (logged as `DID_RELINKED`) and the university re-issues credentials. If they fear the phrase leaked, they rotate keys.

**11. How does key rotation work without the student owning any crypto?**
The registry accepts a *signed* owner change. The wallet signs "move this DID to this new key" with the current key and the backend submits and pays the gas. The backend can only do what the signature says, and only for DIDs linked to a student. The DID stays the same, so credentials keep working.

**12. How are the keys protected in the browser?**
Generated in the browser, then encrypted with a key derived from the password (PBKDF2, 600,000 iterations) using AES-256-GCM, stored in IndexedDB. The password and keys are never sent to the server, and the wallet locks after five minutes idle.

## Privacy and selective disclosure

**13. What is SD-JWT and how does selective disclosure work?**
The signed credential holds only salted hashes of each claim. The holder keeps the plain claims (disclosures). To prove something, they send only the disclosures they choose. The verifier recomputes each hash and checks it appears in the signed list, so claims can be hidden but never faked. Decoy hashes hide how many claims exist.

**14. Is "CGPA at least 7.5" a zero-knowledge proof?**
No, and it is important to say so. The university pre-computes yes/no claims (at least 6, 7, 7.5, 8, 9) and signs them. The student discloses only the threshold claim. It is selective disclosure of issuer-attested statements. True zero-knowledge range proofs (for example BBS+ or a circuit) would allow arbitrary thresholds and are a natural extension.

**15. Does the university learn where a student uses a credential?**
No. Verification never contacts the university. The verifier service has no database access and reads only the presentation and public chain data. The only thing the university's wallet-status endpoint could see is a hash it issued itself, never who asked.

**16. What does the blockchain reveal?**
Credential hashes, the issuer's address, timestamps and the revoked flag. No names or marks. A verifier who sees the same DID in two presentations can correlate them. Per-verifier pseudonymous DIDs would address that.

## Security

**17. How do you prevent replay attacks?**
Each request has a random single-use nonce and an expiry. The wallet signs the nonce and a request-specific audience inside the presentation. The request is consumed after the first attempt. A captured presentation fails on another request (wrong nonce or audience) and on the same request (already used).

**18. What stops a fake issuer?**
Three things: the signature must verify against the key in the issuer's DID document, the issuer must be active in the TrustedIssuerRegistry, and the hash must be anchored on-chain by that issuer.

**19. What about a phishing verifier?**
The wallet shows who asks, why and exactly what is shared. Selective disclosure limits leakage, and a presentation bound to one request cannot be forwarded to a real verifier. The remaining gap is that verifier identity is self-declared, so a production system needs a verifier registry.

**20. How is the admin portal secured?**
bcrypt-hashed passwords, JWT with expiry, login rate limiting, input validation with Zod, Helmet headers, CORS restricted to the three portals, and an audit log of every issuance and revocation. There is no MFA yet.

## Engineering

**21. How did you test it?**
Hardhat tests for the contracts (access control, events, edge cases), Vitest for the backend (all verification failures, SD-JWT tampering, API validation) and for the wallet (encryption, recovery, interoperability with the backend), plus real-chain integration tests (issue, verify, revoke, rotate) and one Playwright end-to-end test of the whole journey.

**22. Why is the verifier code inside the backend?**
For demo convenience. It is a separate router with no database access, so it can be moved to an employer's own server unchanged.

**23. What are the limitations?**
CGPA proofs are issuer-attested rather than zero-knowledge. Verifiers are not authenticated. The signing key is in an environment variable. The OTP is shown in the console. Offers and requests live in memory. The wallet is a web app whose storage is the browser profile. These are listed in `docs/architecture.md` with the fix for each.

**24. How would this scale to many universities?**
Each university registers its own issuer in the registry, whose owner would be a consortium or regulator contract. Verifiers already check the registry, so nothing in the verifier changes. A cheaper chain or layer 2 keeps anchoring costs low, and hashes can be batched in a Merkle tree.

**25. How does this compare with DigiLocker or the National Academic Depository?**
Those are centralized repositories: you trust and query a government server, which also sees each access. This design is decentralized and privacy-preserving by construction, though it would still need integration with existing identity systems for onboarding.

**26. What would you improve next?**
Zero-knowledge range proofs, verifier authentication, per-verifier pseudonymous DIDs, hardware key custody for the university, a mobile wallet with biometrics, and anchoring batches through a Merkle tree to cut gas.
