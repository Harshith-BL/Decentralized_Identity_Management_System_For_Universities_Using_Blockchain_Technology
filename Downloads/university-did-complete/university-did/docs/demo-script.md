# Five-minute demo script

**Setup before the audience arrives (do this once, about 2 minutes)**

1. PostgreSQL running. From the project root: `npm run dev` (wait for "All services are running").
2. Optional: `npm run demo` for the pre-made demo students and the revoked card.
3. Open four things: Admin (5173), Wallet (5174) in a **separate browser profile**, Verifier (5175), and this script.
4. Use a student that is **not** linked yet, for example Rohan (`EN2021002`, `rohan.mehta@student.example.edu`, CGPA 7.2).

---

## 0:00 – The problem (20 seconds)
"Paper degrees are easy to fake, and checking one means phoning the university, who then learns every place a student applies. We built a system where the student holds the proof, the employer checks it instantly, and the university never sees where it is used."

*Point at the three portals:* issuer, holder, verifier.

## 0:20 – Student creates a wallet (40 seconds)
* Wallet: **Create a new wallet**, set a password, show the **12-word phrase** and say: "Keys are created in this browser, encrypted, and never leave it."
* **Link now**: enrollment `EN2021002` + email, enter the code. "Email OTP proves who they are. The wallet also signs a challenge to prove it holds the key."

## 1:00 – University issues a degree (50 seconds)
* Admin: **Students** shows Rohan as **Linked**. **Issue credential, Degree Certificate**.
* "The university signs it, puts only a **hash** on the blockchain, and stores no copy." Show the QR.
* Wallet: **Scan QR / paste link, Add to wallet**. Open it, point at the **"statements you can prove"** badges (CGPA at least 6, 7, but not 7.5).
* Try the link again, or mention: "The offer works exactly once."

## 1:50 – Employer verifies, with privacy (70 seconds)
* Verifier: Degree Certificate, tick only **Degree completed** and **CGPA is at least 7**. **Create request**.
* Wallet: scan or paste. Slow down here: "The student sees who is asking, why, and exactly what is shared. **Stays private:** name, enrollment number, exact CGPA." **Approve and share**.
* Verifier: **VERIFIED** with ten green checks. "Issuer signature, trusted issuer, holder signature, nonce, not expired, anchored on chain, not revoked." Note that only two facts were disclosed.
* **Download PDF report.**
* Then change the request to "CGPA is at least 7.5" and share again: it **fails** ("Requirement not met"). "Rohan's 7.2 is honest. He cannot claim more, because the university signed those answers."

## 3:00 – Revocation (50 seconds)
* Admin: **Credentials, Revoke**, reason "Issued in error".
* Verifier: new request, wallet: share. Result: **FAILED, reason: Credential has been revoked**. "No phone call. Revocation is one transaction on the blockchain and every verifier sees it instantly."
* Wallet: the card now shows **Revoked** and the **Timeline** records it.

## 3:50 – Security highlights (50 seconds)
Pick two, depending on time:
* **Replay:** every request has a one-time nonce and expiry. Show the Audit log or say the replay test.
* **Fake issuer:** "A signature from a key not in the Trusted Issuer Registry fails check two."
* **Lost phone:** Settings, **Rotate keys**. "Same DID, new key, no cryptocurrency needed. The old key stops working."
* **Audit log:** every issue, revoke and DID link, including relinks.

## 4:40 – Wrap up (20 seconds)
"Personal data stays off-chain. The chain holds only hashes, the issuer list and revocation. Honest limits: the CGPA proofs are issuer-attested rather than zero-knowledge, and verifiers are not yet authenticated. Questions?"

---

### If something goes wrong
| Symptom | Quick fix |
|---|---|
| "chain not reachable" in backend log | Restart `npm run dev` (it redeploys the contracts) |
| Wallet page shows a red Vite error | Run `npm install` in `frontend`, then restart |
| No OTP code appears | `DEV_EXPOSE_OTP=true` in `backend/.env`, or read the backend terminal |
| Verification says "not anchored" | The chain was restarted after issuing. Issue a new credential |
| Request expired | Make a new one (choose 15 minutes) |
