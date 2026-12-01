export const shortHash = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

export const fmtDay = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—";

export const CREDENTIAL_LABELS: Record<string, string> = {
  DEGREE: "Degree Certificate",
  MARKSHEET: "Semester Marksheet",
  STUDENT_ID: "Student ID",
  BONAFIDE: "Bonafide Certificate",
};

/** Credential type names as they appear inside the VC. */
export const VC_TYPE_LABELS: Record<string, string> = {
  UniversityDegreeCredential: "Degree Certificate",
  SemesterMarksheetCredential: "Semester Marksheet",
  StudentIdCredential: "Student ID",
  BonafideCertificateCredential: "Bonafide Certificate",
};

export const humanizeKey = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

/* ---------- Selective-disclosure claim catalog (keep in sync with backend CLAIMS_BY_TYPE; a test checks it) ---------- */

export const THRESHOLDS = [6, 7, 7.5, 8, 9];
const t = (prefix: "cgpa" | "sgpa", v: number) => `${prefix}_gte_${String(v).replace(".", "_")}`;

export const CLAIMS_BY_TYPE: Record<string, string[]> = {
  UniversityDegreeCredential: ["degreeCompleted", ...THRESHOLDS.map((v) => t("cgpa", v)), "cgpa", "fullName", "enrollmentNumber", "degree", "department", "graduationYear", "result"],
  SemesterMarksheetCredential: ["semesterPassed", ...THRESHOLDS.map((v) => t("sgpa", v)), "sgpa", "semester", "subjects", "fullName", "enrollmentNumber", "program", "result"],
  StudentIdCredential: ["fullName", "enrollmentNumber", "program", "department", "admissionYear", "status"],
  BonafideCertificateCredential: ["fullName", "enrollmentNumber", "program", "department", "admissionYear", "statement"],
};

const LABELS: Record<string, string> = {
  degreeCompleted: "Degree completed",
  semesterPassed: "Semester passed",
  cgpa: "Exact CGPA",
  sgpa: "Exact SGPA",
  fullName: "Full name",
  enrollmentNumber: "Enrollment number",
  degree: "Degree / program",
  program: "Program",
  department: "Department",
  graduationYear: "Graduation year",
  admissionYear: "Admission year",
  result: "Result",
  semester: "Semester",
  subjects: "Subject-wise marks",
  status: "Status",
  statement: "Statement",
};

/** True for yes/no "proof" claims such as cgpa_gte_7_5 or degreeCompleted. */
export const isProofClaim = (name: string) => /^(cgpa|sgpa)_gte_/.test(name) || name === "degreeCompleted" || name === "semesterPassed";

export function claimLabel(name: string): string {
  if (LABELS[name]) return LABELS[name];
  const m = /^(cgpa|sgpa)_gte_(\d+(?:_\d+)?)$/.exec(name);
  if (m) return `${m[1].toUpperCase()} is at least ${m[2].replace("_", ".")}`;
  return humanizeKey(name);
}

export function claimValueText(name: string, value: unknown): string {
  if (isProofClaim(name) && typeof value === "boolean") return value ? "Yes" : "No";
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return String(value);
}
