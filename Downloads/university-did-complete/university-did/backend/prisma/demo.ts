// Demo data: two extra students whose wallets are ALREADY linked, with credentials issued
// (selective-disclosure format), and one credential REVOKED so the "revoked" failure can be shown instantly.
//
// Requires: the Hardhat node running, contracts deployed (npm run deploy:local) and the database set up (npm run db:setup).
// Run:  npm run db:demo          (add "-- --reset" to clear the demo students' old credential rows first)
// Output: ../demo/demo-kit.json (recovery phrases + credentials for the demo wallets)

import "dotenv/config";
import fs from "fs";
import path from "path";
import { Mnemonic, Wallet, keccak256, toUtf8Bytes } from "ethers";
import { db } from "../src/db";
import { env } from "../src/config";
import { issueAndRecord, revokeAndRecord } from "../src/services/issuance";
import type { CredentialType } from "../src/services/credentials";

const ACTOR = "seed@system";

/** Fixed, public demo phrases derived from a label, so reruns give the same wallets. NEVER use for real identities. */
function demoWallet(label: string) {
  const entropy = "0x" + keccak256(toUtf8Bytes(`university-did-demo:${label}`)).slice(2, 34); // 16 bytes -> 12 words
  const w = Wallet.fromPhrase(Mnemonic.fromEntropy(entropy).phrase);
  return { mnemonic: w.mnemonic!.phrase, address: w.address, did: `did:ethr:${env.DID_NETWORK}:${w.address}` };
}

const STUDENTS = [
  { label: "ananya", enrollmentNumber: "EN2020101", fullName: "Ananya Rao", email: "ananya.rao@student.example.edu", program: "B.Tech Computer Science", department: "CSE", admissionYear: 2020, graduationYear: 2024, cgpa: 8.9 },
  { label: "vikram", enrollmentNumber: "EN2020102", fullName: "Vikram Patel", email: "vikram.patel@student.example.edu", program: "B.Tech Electronics", department: "ECE", admissionYear: 2020, graduationYear: 2024, cgpa: 7.1 },
];

const PLAN: Record<string, { type: CredentialType; label: string; extra?: { semester: number; sgpa: number }; revoke?: string }[]> = {
  ananya: [
    { type: "DEGREE", label: "Degree Certificate" },
    { type: "MARKSHEET", label: "Semester 8 Marksheet", extra: { semester: 8, sgpa: 9.0 } },
    { type: "STUDENT_ID", label: "Student ID" },
  ],
  vikram: [
    { type: "DEGREE", label: "Degree Certificate" },
    { type: "BONAFIDE", label: "Bonafide Certificate" },
    { type: "STUDENT_ID", label: "Student ID (REVOKED: card reported lost)", revoke: "Demo: ID card reported lost" },
  ],
};

async function main() {
  const reset = process.argv.includes("--reset");
  const kit: any[] = [];

  for (const s of STUDENTS) {
    const w = demoWallet(s.label);
    const { label, ...record } = s;
    const student = await db.student.upsert({
      where: { enrollmentNumber: s.enrollmentNumber },
      update: { did: w.did, didLinkedAt: new Date() },
      create: { ...record, did: w.did, didLinkedAt: new Date() },
    });
    if (reset) await db.issuedCredential.deleteMany({ where: { studentId: student.id } });

    const entry = { fullName: s.fullName, enrollmentNumber: s.enrollmentNumber, email: s.email, mnemonic: w.mnemonic, did: w.did, credentials: [] as any[] };
    for (const item of PLAN[label]) {
      const { row, token } = await issueAndRecord({ studentId: student.id, type: item.type, extra: item.extra, format: "sd_jwt", actorEmail: ACTOR });
      if (item.revoke) await revokeAndRecord(row.id, item.revoke, ACTOR);
      entry.credentials.push({ label: item.label, status: item.revoke ? "revoked" : "valid", token });
    }
    kit.push(entry);
    console.log(`Seeded ${s.fullName} (${s.enrollmentNumber}): ${entry.credentials.length} credentials`);
  }

  const dir = path.resolve(process.cwd(), "..", "demo");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "demo-kit.json");
  fs.writeFileSync(file, JSON.stringify({ note: "Public DEMO values only. Never use these phrases for a real identity.", students: kit }, null, 2));
  console.log(`\nDemo kit written to ${file}`);
  console.log("\nTo use it: in the wallet choose 'Restore from 12-word phrase', enter a student's phrase from the kit,");
  console.log("then open Scan QR > 'Import credentials' and paste the credential tokens from the kit.");
}

main()
  .catch((e) => {
    console.error("Demo seed failed:", e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
