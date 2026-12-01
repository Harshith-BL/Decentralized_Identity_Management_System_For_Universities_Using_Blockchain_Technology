# University Decentralized Identity (DID) System

Students receive **tamper-proof digital credentials** (degree certificate, semester marksheet, student ID, bonafide certificate) from their university, keep them in their **own wallet**, and share only what an employer needs. Employers verify instantly **without contacting the university**, and the university never sees where a credential is used.

| Role | App | Port |
|---|---|---|
| Issuer: University Admin Portal | `frontend/admin` | http://localhost:5173 |
| Holder: Student Wallet | `frontend/wallet` | http://localhost:5174 |
| Verifier: Employer Portal | `frontend/verifier` | http://localhost:5175 |
| Backend API | `backend` | http://localhost:4000 |
| Local blockchain (Hardhat) | `contracts` | http://127.0.0.1:8545 |

## What it does

* **did:ethr identities** with the standard `EthereumDIDRegistry`, plus two contracts of ours: `TrustedIssuerRegistry` (who may issue) and `CredentialRevocationRegistry` (hash + revoked flag only).
* **W3C-style credentials as SD-JWT**, so a student can prove "degree completed" or "CGPA at least 7.5" **without revealing the exact marks**.
* **Ten verification checks** with a clear PASS/FAIL checklist and a **downloadable PDF report**: issuer signature, trusted issuer, holder signature, credential belongs to the presenter, fresh nonce (anti-replay), not expired, anchored on-chain, not revoked, type matches, requested claims satisfied.
* **Wallet security:** keys generated in the browser, encrypted (PBKDF2 + AES-GCM) in IndexedDB, 12-word BIP39 recovery, auto-lock, and **gasless key rotation** through the DID registry.
* **Personal data never goes on-chain.** PostgreSQL holds only university-side records, the hash log and an audit log. The credential itself is never stored by the university after delivery.

More detail: [`docs/architecture.md`](docs/architecture.md) (Mermaid diagrams), [`docs/threat-model.md`](docs/threat-model.md), [`docs/demo-script.md`](docs/demo-script.md), [`docs/viva-qa.md`](docs/viva-qa.md).

## Quick start (no Docker for the app, works on Windows, macOS and Linux)

**Prerequisites:** Node.js 18 or newer, and PostgreSQL 14+ (local install **or** `docker compose up -d postgres`).

```bash
npm run setup      # installs everything, creates backend/.env with a random JWT secret
```

Open `backend/.env` and check `DATABASE_URL` matches your PostgreSQL (user, password, **port**). The Docker database uses `postgresql://did:did@localhost:5432/did_university`. Create the empty database first if you use a local install (`CREATE DATABASE did_university;`).

```bash
npm run dev        # blockchain -> deploy contracts -> database -> backend -> three portals
```

When you see **"All services are running"**:

* Admin portal: http://localhost:5173 — sign in with `admin@university.edu` / `Admin@12345`
* Student wallet: http://localhost:5174
* Verifier portal: http://localhost:5175

Optional demo data (two pre-linked students with credentials and one revoked card; writes `demo/demo-kit.json`):

```bash
npm run demo
```

`npm run dev` skips anything already running, so you can also start pieces by hand (see below). Press **Ctrl+C** to stop everything.

### Start the pieces by hand

```bash
cd contracts && npx hardhat node          # terminal 1: local blockchain
cd contracts && npm run deploy:local      # terminal 2: deploy (safe to repeat)
cd backend   && npm run db:setup          # tables + seed (3 demo students, 1 admin)
cd backend   && npm run dev               # terminal 3: API on :4000
cd frontend  && npm run dev:admin         # :5173
cd frontend  && npm run dev:wallet        # :5174
cd frontend  && npm run dev:verifier      # :5175
```

## Quick start with Docker (database, blockchain, contracts and backend)

```bash
docker compose up -d --build     # postgres + chain + deployer + backend
cd frontend && npm install && npm run dev:admin   # and dev:wallet, dev:verifier in other terminals
```

The compose file waits for each step (database healthy, chain healthy, contracts deployed) before starting the backend. Copy `.env.example` to `.env` to override defaults. Stop with `docker compose down` (add `-v` to wipe the database).

> The Docker setup was added last and has had less testing than the quick start above. If a Docker step fails, use the quick start instead.

## Seed data

`npm run setup`/`db:setup` creates the admin and three students:

| Student | Enrollment | Email | Notes |
|---|---|---|---|
| Asha Verma | `EN2021001` | `asha.verma@student.example.edu` | graduated, CGPA 8.6 |
| Rohan Mehta | `EN2021002` | `rohan.mehta@student.example.edu` | graduated, CGPA 7.2 |
| Meera Iyer | `EN2022003` | `meera.iyer@student.example.edu` | not graduated (no degree) |

`npm run demo` adds **Ananya Rao** and **Vikram Patel**, already linked, with credentials including **one revoked ID card**.

The onboarding code is **printed in the backend terminal** (and shown in the wallet while `DEV_EXPOSE_OTP=true`).

## Try it in two minutes

1. **Wallet** (use a separate browser profile): create a wallet, then **Link now** with Rohan's details and the code shown.
2. **Admin:** Students, Rohan shows **Linked**, **Issue credential**, copy the link. In the wallet, **Scan QR**, paste the link, **Add to wallet**.
3. **Verifier:** choose Degree, tick *Degree completed* and *CGPA is at least 7*, **Create request**, copy the link. In the wallet paste it, check **Will be shared / Stays private**, **Approve**.
4. Verifier shows **VERIFIED**. Download the PDF.
5. **Admin:** Credentials, **Revoke**. Repeat step 3: it now **fails with "Credential has been revoked"**.

## Tests

```bash
npm test             # contracts (Hardhat) + backend (Vitest) + frontend/wallet (Vitest)
npm run e2e:install  # once: installs the browser for Playwright
npm run e2e          # one Playwright test of the whole journey (needs the stack running)
```

* `contracts`: access control, events, revocation and registry rules.
* `backend`: verification engine (every failure mode), SD-JWT tampering, API validation. Two **real-chain tests** run automatically when `npx hardhat node` is up and the contracts are deployed, and are skipped otherwise.
* `frontend`: wallet encryption, recovery phrase, interoperability with the backend, the PDF report.
* `e2e`: onboarding, issuance, selective-disclosure verification, PDF download, replay rejection, revocation and the failed re-check.

## Project structure

```
contracts/      Solidity (TrustedIssuerRegistry, CredentialRevocationRegistry, DID registry import), tests, deploy script
backend/        Express + TypeScript + Prisma: admin API, onboarding, issuance, verifier service, key-rotation relay
frontend/
  shared/       component library, API helper, claim catalog (used by all portals)
  admin/        University Admin Portal
  wallet/       Student Wallet (keys, vault, SD-JWT, rotation)
  verifier/     Employer Verification Portal (+ PDF report)
e2e/            Playwright end-to-end test
docs/           architecture, threat model, demo script, viva Q&A
scripts/        setup.mjs, dev.mjs (one-command setup and start)
docker-compose.yml, .env.example
```

## Configuration

`backend/.env` (created by `npm run setup`, documented in `backend/.env.example`):

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | signs admin sessions and OTP hashes. Keep it secret and long |
| `RPC_URL`, `CHAIN_ID`, `DID_NETWORK` | which blockchain and the `did:ethr:<network>` label |
| `UNIVERSITY_PRIVATE_KEY` | the university's signing key (a public Hardhat key by default: **local demo only**) |
| `DEV_EXPOSE_OTP` | `true` shows the onboarding code in the wallet. Never in production |

Deploying to a public testnet (Polygon Amoy or Sepolia): see section 7 of [`docs/architecture.md`](docs/architecture.md).

## Troubleshooting

| Problem | Fix |
|---|---|
| `Authentication failed against database server` | `DATABASE_URL` in `backend/.env` has the wrong user, password or **port** (local PostgreSQL installs often use 5433 when several versions exist) |
| Backend log: `chain not reachable` or `could not decode result data` | The chain was restarted and is empty. Restart `npm run dev` (it redeploys). Credentials issued before the restart must be issued again |
| No onboarding code appears | It is printed in the **backend terminal**. Set `DEV_EXPOSE_OTP=true` to show it in the wallet. The enrollment number and email must match a student exactly |
| Wallet shows a red Vite error about a missing package | `npm install` in `frontend`, then restart |
| `docker compose` cannot connect to the Docker engine | Start Docker Desktop, or use the no-Docker quick start with a local PostgreSQL |
| PowerShell curl JSON errors | Use `Invoke-RestMethod` with `ConvertTo-Json`, or just use the portals |
| A request in the verifier expired | Requests live 2 to 15 minutes. Create a new one |

## Limitations

The "CGPA at least X" proofs are issuer-attested rather than zero-knowledge. Verifiers are not authenticated. The university key is an environment variable. The OTP is not emailed. See [`docs/architecture.md`](docs/architecture.md#6-limitations-be-upfront-about-these).

## Licence

Final-year project. Use for learning and demonstration. Do not reuse the public demo keys for anything real.
