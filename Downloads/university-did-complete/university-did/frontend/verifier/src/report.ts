import { jsPDF } from "jspdf";
import { VC_TYPE_LABELS, VerificationResult, PresentationRequestView, claimLabel, claimValueText, fmtDate } from "@did/ui";

/** Builds the verification report as a PDF (no DOM needed, so it can be unit-tested). */
export function buildReportPdf(result: VerificationResult, request: PresentationRequestView): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const M = 16;
  let y = 18;

  const ensure = (h: number) => {
    if (y + h > 285) {
      doc.addPage();
      y = 18;
    }
  };
  const text = (t: string, size = 10, style: "normal" | "bold" = "normal", color: [number, number, number] = [30, 41, 59], indent = 0) => {
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(...color);
    for (const line of doc.splitTextToSize(t, W - 2 * M - indent) as string[]) {
      ensure(size * 0.5);
      doc.text(line, M + indent, y);
      y += size * 0.45 + 1;
    }
  };
  const gap = (n = 3) => {
    y += n;
  };

  text("Credential Verification Report", 18, "bold", [67, 56, 202]);
  text(`Verifier: ${request.verifierName}`, 10);
  text(`Purpose: ${request.purpose}`, 10);
  text(`Checked: ${fmtDate(result.verifiedAt)}`, 10, "normal", [100, 116, 139]);
  gap(4);

  // verdict banner
  ensure(22);
  const bg: [number, number, number] = result.passed ? [220, 252, 231] : [254, 226, 226];
  doc.setFillColor(...bg);
  doc.roundedRect(M, y - 5, W - 2 * M, 18, 2, 2, "F");
  const fg: [number, number, number] = result.passed ? [22, 101, 52] : [153, 27, 27];
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...fg);
  doc.text(result.passed ? "VERIFIED" : "VERIFICATION FAILED", M + 4, y + 2);
  if (!result.passed && result.reason) {
    doc.setFont("helvetica", "normal").setFontSize(10);
    doc.text(`Reason: ${result.reason}`, M + 4, y + 9);
  }
  y += 20;
  gap(2);

  text("Checks", 12, "bold");
  gap(1);
  for (const c of result.checks) {
    const tag = c.status === "pass" ? "PASS" : c.status === "fail" ? "FAIL" : "SKIPPED";
    const color: [number, number, number] = c.status === "pass" ? [22, 101, 52] : c.status === "fail" ? [153, 27, 27] : [100, 116, 139];
    ensure(10);
    doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...color);
    doc.text(tag, M, y);
    y -= 0; // keep the label on the same baseline as the first text line
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(c.label, W - 2 * M - 18) as string[];
    doc.text(lines, M + 18, y);
    y += lines.length * 4.6;
    if (c.detail) {
      doc.setFontSize(8.5).setTextColor(100, 116, 139);
      const d = doc.splitTextToSize(c.detail, W - 2 * M - 18) as string[];
      doc.text(d, M + 18, y);
      y += d.length * 4;
    }
    y += 1.5;
  }
  gap(3);

  const cr = result.credential;
  if (cr) {
    text(`Credential: ${VC_TYPE_LABELS[cr.type] ?? cr.type}`, 12, "bold");
    gap(1);
    const entries = Object.entries(cr.subject).filter(([k]) => k !== "id");
    if (entries.length === 0) text("No personal details were disclosed by the holder.", 10, "normal", [100, 116, 139]);
    else {
      text("Information disclosed by the holder", 10, "bold");
      for (const [k, v] of entries) text(`${claimLabel(k)}: ${claimValueText(k, v)}`, 10, "normal", [30, 41, 59], 3);
    }
    gap(2);
    text("Everything else in the credential stayed private with the holder.", 8.5, "normal", [100, 116, 139]);
    gap(3);
    text(`Issuer: ${cr.issuer}`, 8.5, "normal", [100, 116, 139]);
    text(`Holder: ${cr.holder}`, 8.5, "normal", [100, 116, 139]);
    text(`Credential hash: ${cr.hash}`, 8.5, "normal", [100, 116, 139]);
    text(`Issued: ${fmtDate(cr.issuedAt)}   Expires: ${cr.expiresAt ? fmtDate(cr.expiresAt) : "never"}`, 8.5, "normal", [100, 116, 139]);
  }
  gap(6);
  text("Verified from the credential itself and public blockchain data. The issuing university was not contacted.", 8, "normal", [100, 116, 139]);
  return doc;
}

export function downloadReportPdf(result: VerificationResult, request: PresentationRequestView) {
  buildReportPdf(result, request).save(`verification-report-${request.id.slice(0, 8)}.pdf`);
}
