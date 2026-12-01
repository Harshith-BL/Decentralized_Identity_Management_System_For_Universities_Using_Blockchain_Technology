# Threat model

Short, honest, and tied to what the code actually does. "Where" points to the code or test that backs each claim.

## Assets

| Asset | Why it matters |
|---|---|
| Student's private key and 12-word phrase | Controls the student's identity and who can present their credentials |
| Credentials (SD-JWT) | Contain personal and academic data |
| University signing key | Anyone holding it can issue "official" credentials |
| Trusted Issuer Registry | Decides which issuers verifiers believe |
| Student records and audit log (PostgreSQL) | Personal data and the accountability trail |

## Actors

Honest student, honest verifier, university admin, and attackers: a stranger, a malicious student, a malicious verifier, someone with the student's device, someone who can read the network.

## The five required scenarios

### 1. Lost key
* **Attack or accident:** the student loses the phone or forgets the wallet password.
* **Mitigations:** the 12-word BIP39 phrase restores the same key and DID (`RestoreWallet`, test `restores the same address from the 12 words`). If the phrase is lost too, the student can create a new wallet and re-link it through the email OTP, which the university sees as `DID_RELINKED` in the audit log. The university can revoke old credentials and issue new ones.
* **Residual risk:** whoever has the phrase *is* the student. Losing it and the device together means starting again with the university.

### 2. Fake issuer
* **Attack:** someone creates credentials that look like they come from the university, or signs with their own key but claims the university's DID.
* **Mitigations:** the verifier resolves the issuer's DID and checks the signature against the key the registry says controls it (test `FAILS a credential signed by an attacker pretending to be the university`). It also asks `TrustedIssuerRegistry.isTrusted(issuer)`, so a genuinely valid signature from an unregistered key is rejected (test `FAILS when the issuer is not in the trusted registry`). The hash must also be anchored on-chain by that same issuer (test `FAILS a credential whose hash was never anchored`).
* **Residual risk:** if the university's signing key leaks, an attacker can issue convincing credentials until the university deactivates the issuer (`deactivateIssuer`) and rotates its key. See "university key compromise" below.

### 3. Replay attack
* **Attack:** an attacker captures a presentation (network, shoulder surfing, malicious verifier) and submits it again, or to a different verifier.
* **Mitigations:** every request has a random single-use nonce and an expiry. The wallet signs the nonce **and** the request-specific audience into the presentation, so it only works for that one request. After the first attempt the request is marked used and later submissions get `409 REPLAY` (test `FAILS a replayed presentation`, `wrong nonce`, `wrong audience`, and the API test for `REPLAY`). The presentation itself also expires after five minutes.
* **Residual risk:** an attacker who intercepts and submits *before* the real verifier receives it could use the request once. Use HTTPS in any real deployment. A request is consumed by its first attempt, even a failed one, so a verifier must create a new request after a failure.

### 4. Stolen device
* **Attack:** someone gets the student's phone or laptop.
* **Mitigations:** keys and credentials are stored encrypted (PBKDF2, 600,000 iterations, then AES-256-GCM) and the wallet locks after five minutes idle. The password is never stored. The student can restore from the phrase on a new device and **rotate keys**, which makes the stolen copy of the old key useless: the DID registry then names a new controller and presentations signed with the old key fail (real-chain test `gasless key rotation`). The university can also revoke individual credentials.
* **Residual risk:** until the student rotates, a thief who knows or guesses the password can present credentials. A weak password can be brute-forced offline. There is no remote wipe.

### 5. Phishing verifier
* **Attack:** a fake employer asks for more than it needs, or tricks the student into sharing with a lookalike site.
* **Mitigations:** the wallet shows who is asking, why, and exactly which claims will be shared and which stay private before anything is signed. Selective disclosure limits the damage: the verifier can only learn what the student reveals, and yes/no claims avoid giving exact marks. The presentation is bound to one request, so a phishing verifier cannot forward it to a real employer (`wrong audience` test). The wallet only accepts offers and requests from its configured backend origin, so a QR code pointing at an unknown server is refused.
* **Residual risk:** the verifier's name is self-declared, so a convincing liar can still ask the student for non-sensitive claims. A production system needs verifier registration or verifiable verifier identities.

## Additional threats

| Threat | Mitigation | Residual risk |
|---|---|---|
| Copied credential presented by someone else | Credential `sub` must equal the DID that signed the presentation (check "belongs to the presenter") | None for the credential itself |
| Holder edits a disclosed value (claims a higher CGPA band) | Each disclosure's digest must match the issuer-signed `_sd` list (tests `edits a disclosed value`, `copied from a different credential`) | None known |
| Student relinks someone else's DID or hijacks an enrollment | Needs the email OTP **and** a signature from the DID key. Attempts are limited (5 tries, 10 minutes, rate limiting). Relinking is logged as `DID_RELINKED` with the previous DID | Anyone controlling the student's email can relink. Credentials already issued stay bound to the old DID, but new ones would go to the new DID |
| OTP guessing | 6 digits, 5 attempts, 10 minute expiry, HMAC-stored, rate limited | Email account takeover |
| Enumeration of students | Onboarding start returns the same reply whether or not the student exists | Timing differences are small but not eliminated |
| Admin account takeover | bcrypt hashes, JWT, login rate limit, audit log of every issue and revoke | No MFA. Default seed password must be changed |
| Malicious offer QR | Offer only works once and expires in 15 minutes. The wallet claims only from its configured backend and only on a button press. It rejects credentials issued to another DID | None known |
| Backend compromise | The backend never sees student private keys and does not store credentials after delivery. It can issue credentials (it holds the university key) and read student records | The issuing key is in an environment variable. Use an HSM or KMS in production |
| University key compromise | Deactivate the issuer in `TrustedIssuerRegistry`. Verifiers stop trusting it immediately. Register a new issuer key | Credentials signed before deactivation must be re-issued under the new key |
| Free gas abuse of the rotation relay | Relay only serves DIDs linked to a student, checks the signature before paying gas, is rate limited | Relay account must be funded |
| Privacy correlation | The chain stores only hashes and addresses. The university is never contacted at verification time. Request and result data lives only in verifier memory | A verifier who sees the same DID twice can link the two presentations. Per-verifier pseudonymous DIDs would fix this |
| Network attacker | Use HTTPS in any real deployment. CORS restricted to the three portals. Helmet security headers on the API | The local demo uses plain HTTP |
| Cross-site scripting in a portal | React escapes output. No `dangerouslySetInnerHTML` anywhere | Portals set no Content Security Policy yet |
| Revocation not noticed by the student | Wallet checks status on the credentials page and marks it | Offline wallets learn later. Verifiers always check live |

## What is **not** protected

* A student who deliberately shows their credential to someone: that is their right.
* Metadata at the network level (who talked to the verifier service and when).
* Data the university already holds in its own database.
