# Architecture

A university issues tamper-proof credentials; a student keeps them in their own wallet; an employer verifies them instantly without asking the university. Personal data never goes on the blockchain.

## 1. Components

```mermaid
flowchart LR
  subgraph Issuer["Issuer: University"]
    ADMIN["Admin Portal<br/>React, port 5173"]
    API["Backend API<br/>Express + TypeScript, port 4000"]
    DB[("PostgreSQL<br/>student records, hash log, audit log")]
  end
  subgraph Holder["Holder: Student"]
    WALLET["Student Wallet<br/>React, port 5174<br/>keys in browser, encrypted IndexedDB"]
  end
  subgraph Verifier["Verifier: Employer"]
    VPORTAL["Verifier Portal<br/>React, port 5175"]
    VSVC["Verification service<br/>no database access"]
  end
  subgraph Chain["Blockchain: Hardhat locally, Amoy or Sepolia for testnet"]
    DIDREG["EthereumDIDRegistry<br/>DIDs and keys"]
    TIR["TrustedIssuerRegistry<br/>who may issue"]
    REV["CredentialRevocationRegistry<br/>hash + revoked flag"]
  end

  ADMIN -->|"JWT, issue and revoke"| API
  API --> DB
  API -->|"anchor and revoke hashes"| REV
  DEPLOY["Deploy script"] -->|"registers the university as trusted issuer"| TIR
  WALLET -->|"onboarding, claim credential"| API
  WALLET -->|"signed presentation"| VSVC
  VPORTAL -->|"create request, poll result"| VSVC
  VSVC -->|"read only checks"| TIR
  VSVC -->|"read only checks"| REV
  VSVC -->|"resolve did:ethr"| DIDREG
  API -->|"relay key rotation, gas only"| DIDREG
```

In this demo the verification service is hosted inside the backend process for convenience, but it is a separate router with **no database access**. It uses only the presentation itself and public chain data. In a real deployment the employer would run it.

## 2. What is stored where

| Data | Where | Why |
|---|---|---|
| Student record (name, enrollment, program, CGPA, email) | University PostgreSQL | The university already holds this |
| Credential hash, type, dates, tx hashes, revoke reason | University PostgreSQL | Audit and admin view. **Never the credential itself** |
| The credential (SD-JWT) | Student's wallet only, encrypted in IndexedDB | The student owns it. The server forgets it once it is claimed |
| Private keys and the 12-word phrase | Student's browser only, encrypted with PBKDF2 + AES-GCM | Never sent to any server |
| Credential hash + revoked flag + issuer address | Blockchain | Public, tamper-proof status. Reveals no personal data |
| Issuer allow-list | Blockchain (TrustedIssuerRegistry) | Verifiers check "is this issuer legitimate" without asking anyone |
| DID to key mapping | Blockchain (EthereumDIDRegistry) | Standard did:ethr resolution and key rotation |
| Presentation requests and results | Verifier service memory | Short-lived (minutes), single use |

## 3. Credential format

A credential is an **SD-JWT**: a normal signed JWT whose personal claims are replaced by salted hashes, followed by the disclosures that open them.

```
<issuer-signed JWT> ~ <disclosure 1> ~ <disclosure 2> ~ ... ~
```

Signed payload (simplified): `iss` (university DID), `sub` (student DID), `vct` (credential type), `nbf`, `exp`, `jti`, and `_sd`, a sorted list of digests, some of them **decoys** so the number of claims is not revealed.

Each disclosure is `base64url([salt, "cgpa", 8.6])`. Its digest is `base64url(SHA-256(disclosure))`. A verifier recomputes the digest and checks it is in the signed `_sd` list, so a holder can hide a claim but can never invent or alter one.

The issuer also pre-computes yes/no claims (`degreeCompleted`, `cgpa_gte_7_5`, `sgpa_gte_8`, ...). A student proves "CGPA at least 7.5" by disclosing only that claim, so the exact CGPA stays hidden. These are **issuer-attested statements, not zero-knowledge range proofs**. See the limitations.

**What is anchored on chain:** `keccak256` of the issuer-signed JWT (the part before the first `~`). It is the same whichever disclosures the holder later shows, so revocation works for every presentation of that credential.

## 4. Flows

### A. Student onboarding (links a wallet DID to a student record)

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Wallet
  participant B as Backend
  participant D as PostgreSQL
  S->>W: create wallet
  W->>W: generate keys in browser, 12 word phrase, DID
  S->>W: enter enrollment number and email
  W->>B: start onboarding with enrollment, email, DID
  B->>D: find student, check email matches
  B-->>S: one-time code by email, printed to the console in this demo
  S->>W: enter code
  W->>W: sign challenge with DID key
  W->>B: verify with code and signature
  B->>B: check code, expiry, attempts, signature matches DID
  B->>D: link DID to student, write audit log
  B-->>W: linked
```

The signature proves the wallet really holds the DID key. The code proves the person controls the student's email.

### B. Issuance

```mermaid
sequenceDiagram
  autonumber
  actor A as Admin
  participant P as Admin Portal
  participant B as Backend
  participant C as Blockchain
  participant D as PostgreSQL
  participant W as Student Wallet
  A->>P: choose student and credential type
  P->>B: issue request with admin JWT
  B->>B: build SD-JWT, sign with university key
  B->>C: anchor hash in CredentialRevocationRegistry
  B->>D: log hash and metadata, audit entry
  B->>B: hold credential in memory for one claim
  B-->>P: one-time offer QR and link
  A->>W: student scans the QR
  W->>B: claim offer
  B-->>W: credential, then forgotten
  W->>W: store encrypted in IndexedDB
```

### C and D. Presentation and verification

```mermaid
sequenceDiagram
  autonumber
  actor E as Employer
  participant V as Verifier Portal
  participant S as Verification service
  participant W as Student Wallet
  actor St as Student
  participant C as Blockchain
  E->>V: what do I need to know
  V->>S: create request with claims, expiry
  S-->>V: request id, random nonce, QR
  St->>W: scan QR
  W->>S: fetch request details
  W->>St: show who asks, why, what is shared, what stays private
  St->>W: approve
  W->>W: reveal only requested claims, sign presentation with DID key, nonce and audience inside
  W->>S: submit presentation
  S->>C: resolve holder and issuer DIDs, check trusted issuer, anchor, revocation
  S->>S: run all checks, mark request used
  S-->>V: PASS or FAIL checklist
  V-->>E: verification report and PDF
```

The ten checks: issuer signature, issuer trusted, holder signature, credential belongs to the presenter, nonce fresh, not expired, hash anchored by the issuer, not revoked, type matches, requested claims disclosed and satisfied.

### E. Revocation

```mermaid
sequenceDiagram
  autonumber
  actor A as Admin
  participant B as Backend
  participant C as Blockchain
  participant D as PostgreSQL
  participant V as Any verifier
  A->>B: revoke credential with reason
  B->>C: revokeCredential(hash), only the issuing account may call it
  B->>D: mark revoked, audit entry
  V->>C: isRevoked(hash)
  C-->>V: true
  V-->>V: verification FAILS with reason revoked
```

### F. Key rotation and recovery

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant W as Wallet
  participant B as Backend
  participant C as DID Registry
  S->>W: rotate keys
  W->>W: generate NEW key and NEW 12 word phrase
  W->>B: ask owner and nonce for my DID
  B->>C: identityOwner and nonce
  W->>W: sign changeOwner digest with CURRENT key
  W->>B: send signature, no private key
  B->>B: check signature locally, DID must belong to a student
  B->>C: changeOwnerSigned, backend pays the gas
  C-->>B: owner is now the new key
  W->>W: switch vault to the new phrase
```

The DID string does not change, so all credentials keep working. Only the new key can sign presentations afterwards. **Recovery** from the 12 words restores the same key; if keys were rotated, restore with the newest phrase plus the DID.

## 5. Design decisions

* **did:ethr**: the standard `EthereumDIDRegistry` gives DIDs, key rotation and resolution with no custom code to trust.
* **Hash on chain, data off chain**: public chains are permanent and public, which conflicts with privacy law (right to erasure). Only a salted-content hash goes on chain.
* **Anchor then revoke**: the issuer anchors the hash at issuance so it is bound to that issuer. Only that issuer may revoke it. Without this, anyone could pre-revoke someone else's hash.
* **Holder binding through the DID**: the presentation is signed by the DID key and the credential's `sub` must equal that DID, so a copied credential is useless to another person.
* **Gasless rotation**: students need no cryptocurrency. The relay can only submit a message the key holder signed.
* **Verifier independence**: no database access, only the presentation and the chain. The university is never contacted, so it cannot see where credentials are used.
* **In-memory offers and requests**: they live minutes, are single-use and hold no durable personal data. The cost is that a backend restart drops them.

## 6. Limitations (be upfront about these)

* "CGPA at least X" is attested by the issuer in advance. A true zero-knowledge range proof (for example BBS+ or a ZK circuit) would allow any threshold, but needs heavier cryptography.
* Verifiers are not authenticated. The verifier name the student sees is self-declared. A production system needs a verifier registry or `did:web` identities.
* The university backend pays gas for anchoring and rotation and holds the issuing key in an environment variable. A production deployment would use an HSM or KMS and multi-signature control.
* Email OTP is printed to the console in the demo. Real use needs an email or SMS service.
* Only one student wallet per student record. Re-linking is allowed (it is the lost-phrase path) and is logged as `DID_RELINKED`.
* The wallet is a web app. The browser profile is the storage, so clearing site data deletes the wallet unless the phrase is kept.
* Credential contents are not stored by the university after delivery, so a student who loses the wallet must ask for re-issue.
* The local chain (Hardhat) resets when restarted. The deploy script redeploys automatically; credentials anchored on the old chain then fail the anchor check and must be re-issued.

## 7. Testnet deployment (Polygon Amoy or Sepolia)

1. In `contracts/.env` set `DEPLOYER_PRIVATE_KEY` (a funded testnet account) and optionally the RPC URL.
2. `cd contracts && npm run deploy:amoy` (or `deploy:sepolia`). Addresses are saved to `contracts/deployments/<network>.json`.
3. In `backend/.env` set `RPC_URL`, `CHAIN_ID` (80002 for Amoy, 11155111 for Sepolia), `DID_NETWORK` (for example `amoy`), `UNIVERSITY_PRIVATE_KEY` (the **same** deployer key, because it is registered as the trusted issuer) and `DEPLOYMENTS_FILE=../contracts/deployments/amoy.json`.
4. The backend account needs testnet funds, because it pays gas for anchoring, revocation and key-rotation relays.
5. Wallets show DIDs as `did:ethr:<DID_NETWORK>:0x...`, so use a fresh database and wallets after switching networks.
