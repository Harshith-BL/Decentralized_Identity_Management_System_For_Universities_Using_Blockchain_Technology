import { Browser, BrowserContext, Page, expect, test } from "@playwright/test";

const ADMIN = "http://localhost:5173";
const WALLET = "http://localhost:5174";
const VERIFIER = "http://localhost:5175";
const API = "http://localhost:4000";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@university.edu";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin@12345";
const WALLET_PASSWORD = "e2e-wallet-password-1";

// A brand-new student per run, so the test never collides with seed or earlier runs.
const stamp = Date.now().toString().slice(-8);
const STUDENT = { enrollment: `E2E${stamp}`, name: "Eve Tester", email: `eve.${stamp}@student.example.edu` };

/** Waits until the backend is up, the chain is reachable and the university issuer is trusted. */
async function waitForStack() {
  const end = Date.now() + 120_000;
  let last = "";
  while (Date.now() < end) {
    try {
      const r = await fetch(`${API}/api/health`);
      const j: any = await r.json();
      if (j.chain?.connected && j.chain?.issuerTrusted) return;
      last = JSON.stringify(j.chain);
    } catch (e: any) {
      last = String(e.message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Backend/chain not ready: ${last}. Is PostgreSQL running and is "npm run dev" healthy?`);
}

/** The wallet may lock/reload between steps; unlock it if the lock screen appears. */
async function ensureUnlocked(page: Page) {
  const unlock = page.getByRole("button", { name: "Unlock" });
  const locked = await unlock.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false);
  if (locked) {
    await page.getByLabel("Wallet password").fill(WALLET_PASSWORD);
    await unlock.click();
  }
}

async function openWalletLink(wallet: Page, url: string) {
  await wallet.goto(url);
  await ensureUnlocked(wallet);
}

async function createWallet(wallet: Page) {
  await wallet.goto(WALLET);
  await wallet.getByRole("button", { name: "Create a new wallet" }).click();
  await wallet.getByLabel("Wallet password").fill(WALLET_PASSWORD);
  await wallet.getByLabel("Confirm password").fill(WALLET_PASSWORD);
  await wallet.getByRole("button", { name: "Continue" }).click();

  // Step 2: read the 12 words from the screen, as a student would write them down.
  const words = await wallet.locator("div.grid-cols-3 span.font-mono").allInnerTexts();
  expect(words).toHaveLength(12);
  await wallet.getByLabel("I have written down my 12 words").check();
  await wallet.getByRole("button", { name: "Continue" }).click();

  // Step 3: answer the two confirmation prompts.
  const prompts = wallet.locator("label", { hasText: /Word #\d+/ });
  expect(await prompts.count()).toBe(2);
  for (let i = 0; i < 2; i++) {
    const label = await prompts.nth(i).innerText();
    const n = Number(/Word #(\d+)/.exec(label)![1]);
    await prompts.nth(i).locator("input").fill(words[n - 1]);
  }
  await wallet.getByRole("button", { name: "Create wallet" }).click();
  await expect(wallet.getByRole("heading", { name: "My credentials" })).toBeVisible();
  return words;
}

async function linkWalletToStudent(wallet: Page) {
  await wallet.getByRole("link", { name: "Link now" }).click();
  await wallet.getByLabel("Enrollment number").fill(STUDENT.enrollment);
  await wallet.getByLabel("University email").fill(STUDENT.email);
  await wallet.getByRole("button", { name: "Send code" }).click();
  // Demo mode shows the OTP on screen (DEV_EXPOSE_OTP=true); a real deployment would email it.
  const hint = await wallet.getByText(/Demo mode: your code is \d{6}/).innerText();
  const code = /(\d{6})/.exec(hint)![1];
  await wallet.getByLabel("6-digit code").fill(code);
  await wallet.getByRole("button", { name: "Verify and link" }).click();
  await expect(wallet.getByText(/Your wallet is linked to enrollment/)).toBeVisible();
}

async function adminLogin(admin: Page) {
  await admin.goto(ADMIN);
  await admin.getByLabel("Email").fill(ADMIN_EMAIL);
  await admin.getByLabel("Password").fill(ADMIN_PASSWORD);
  await admin.getByRole("button", { name: "Sign in" }).click();
  await expect(admin.getByRole("heading", { name: "Students" })).toBeVisible();
}

async function addStudent(admin: Page) {
  await admin.getByRole("button", { name: "+ Add student" }).click();
  await admin.getByLabel("Enrollment no.").fill(STUDENT.enrollment);
  await admin.getByLabel("Full name").fill(STUDENT.name);
  await admin.getByLabel("Email (OTP is sent here)").fill(STUDENT.email);
  await admin.getByLabel("Program", { exact: true }).fill("B.Tech Computer Science");
  await admin.getByLabel("Department").fill("CSE");
  await admin.getByLabel("Admission year").fill("2021");
  await admin.getByLabel("Graduation year").fill("2025");
  await admin.getByLabel("CGPA").fill("8.2");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByRole("row").filter({ hasText: STUDENT.enrollment })).toBeVisible();
}

async function issueDegree(admin: Page): Promise<string> {
  await admin.reload(); // pick up the freshly linked wallet
  const row = admin.getByRole("row").filter({ hasText: STUDENT.enrollment });
  await expect(row.getByText("Linked")).toBeVisible();
  await row.getByRole("button", { name: "Issue credential" }).click();
  await admin.getByRole("button", { name: "Issue and anchor" }).click();
  await expect(admin.getByText(/issued to Eve Tester and anchored on-chain/)).toBeVisible();
  const link = await admin.getByLabel("Or send this link").inputValue();
  expect(link).toContain("/#/offer?");
  await admin.getByRole("button", { name: "Done" }).click();
  return link;
}

async function newVerifierRequest(verifier: Page): Promise<string> {
  await verifier.goto(`${VERIFIER}/#/`);
  // Defaults: Degree Certificate, asking only for "Degree completed" and "CGPA is at least 7.5".
  await verifier.getByRole("button", { name: "Create request and show QR" }).click();
  await expect(verifier.getByText("Waiting for the candidate")).toBeVisible();
  const link = await verifier.locator("input[readonly]").inputValue();
  expect(link).toContain("/#/present?");
  return link;
}

test.describe.configure({ mode: "serial" });

test("full flow: onboard, issue, present with selective disclosure, verify, revoke, fail", async ({ browser }: { browser: Browser }) => {
  await waitForStack();

  // Three separate browser contexts = three different people on three different devices.
  const adminCtx: BrowserContext = await browser.newContext({ acceptDownloads: true });
  const walletCtx: BrowserContext = await browser.newContext();
  const verifierCtx: BrowserContext = await browser.newContext({ acceptDownloads: true });
  const admin = await adminCtx.newPage();
  const wallet = await walletCtx.newPage();
  const verifier = await verifierCtx.newPage();

  // --- A. Student onboarding -------------------------------------------------------------
  await adminLogin(admin);
  await addStudent(admin);
  await createWallet(wallet);
  await linkWalletToStudent(wallet);

  // --- B. Issuance -----------------------------------------------------------------------
  const offerLink = await issueDegree(admin);
  await openWalletLink(wallet, offerLink);
  await wallet.getByRole("button", { name: "Add to wallet" }).click();
  await expect(wallet.getByRole("heading", { name: "Degree Certificate" })).toBeVisible();
  await expect(wallet.getByText("Valid", { exact: true })).toBeVisible();

  // The offer works only once: the university does not keep the credential.
  const second = await fetch(`${API}/api/offers/${new URL(offerLink).hash.match(/id=([^&]+)/)![1]}/claim`, { method: "POST" });
  expect(second.status).toBe(404);

  // --- C + D. Presentation and verification (selective disclosure) -----------------------
  const presentLink1 = await newVerifierRequest(verifier);
  await openWalletLink(wallet, presentLink1);
  await expect(wallet.getByText("Will be shared")).toBeVisible();
  await expect(wallet.getByText("Stays private")).toBeVisible();
  // exact marks and identity are NOT in the shared list
  await expect(wallet.getByText("Exact CGPA")).toBeVisible(); // listed under "Stays private"
  await wallet.getByRole("button", { name: "Approve and share" }).click();
  await expect(wallet.getByText("The verifier accepted your credential.")).toBeVisible();

  await expect(verifier.getByText("VERIFIED", { exact: true })).toBeVisible();
  await expect(verifier.getByText("Degree completed")).toBeVisible();
  await expect(verifier.getByText("Everything else in the credential stayed private with the holder.")).toBeVisible();
  // the exact CGPA and the student's name must not be visible to the verifier
  await expect(verifier.getByText("8.2", { exact: true })).toHaveCount(0);
  await expect(verifier.getByText("Eve Tester")).toHaveCount(0);

  // Downloadable PDF report
  const [download] = await Promise.all([verifier.waitForEvent("download"), verifier.getByRole("button", { name: "Download PDF report" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);

  // Replay protection: submitting to the same (already used) request again is refused by the API.
  const reqId = new URL(presentLink1).hash.match(/id=([^&]+)/)![1];
  const replay = await fetch(`${API}/api/verifier/requests/${reqId}/present`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ presentation: "x".repeat(40) }) });
  expect(replay.status).toBe(409);

  // --- E. Revocation ---------------------------------------------------------------------
  await admin.getByRole("link", { name: "Credentials" }).click();
  const credRow = admin.getByRole("row").filter({ hasText: STUDENT.enrollment });
  await credRow.getByRole("button", { name: "Revoke" }).click();
  await admin.getByLabel("Reason").fill("E2E test: degree issued in error");
  await admin.locator("form").getByRole("button", { name: "Revoke" }).click();
  await expect(credRow.getByText("Revoked")).toBeVisible();

  // The very next verification fails with the reason "revoked".
  const presentLink2 = await newVerifierRequest(verifier);
  await openWalletLink(wallet, presentLink2);
  await wallet.getByRole("button", { name: "Approve and share" }).click();
  await expect(wallet.getByText("The verifier rejected it: Credential has been revoked")).toBeVisible();
  await expect(verifier.getByText("VERIFICATION FAILED")).toBeVisible();
  await expect(verifier.getByText("Reason: Credential has been revoked")).toBeVisible();

  // The wallet notices the revocation too and records it on the timeline.
  await wallet.goto(`${WALLET}/#/`);
  await ensureUnlocked(wallet);
  await expect(wallet.getByText("Revoked", { exact: true })).toBeVisible();
  await wallet.getByRole("link", { name: "Timeline" }).click();
  await expect(wallet.getByText(/was revoked by the university/)).toBeVisible();
  await expect(wallet.getByText(/Shared Degree Certificate with Acme Corp HR/).first()).toBeVisible();

  await Promise.all([adminCtx.close(), walletCtx.close(), verifierCtx.close()]);
});
