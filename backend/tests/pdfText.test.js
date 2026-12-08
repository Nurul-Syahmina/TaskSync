const test = require("node:test");
const assert = require("node:assert/strict");
const {
  extractPdfText,
  validateExtractedText,
  MAX_BRIEF_TEXT_LENGTH,
  mapParseError
} = require("../src/services/pdfText");

function makePdf(content) {
  const stream = `<< /Length ${Buffer.byteLength(content, "binary")} >>\nstream\n${content}\nendstream`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    stream
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, "binary"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "binary");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "binary");
}

test("extracts selectable text from a PDF using the v2 parser", async () => {
  const pdf = makePdf("BT /F1 18 Tf 20 80 Td (TaskSync sample brief) Tj ET");
  assert.match(await extractPdfText(pdf), /TaskSync sample brief/);
});

test("reports empty or scanned PDFs as having no selectable text and explains OCR is unavailable", async () => {
  const pdf = makePdf("q Q");
  await assert.rejects(extractPdfText(pdf), (error) =>
    error.code === "PDF_NO_TEXT" && error.message.includes("OCR is not supported yet")
  );
});

test("rejects malformed PDFs with a clear error", async () => {
  await assert.rejects(extractPdfText(Buffer.from("%PDF-1.4\n%%EOF")), (error) =>
    error.code === "PDF_UNREADABLE" && error.status === 422
  );
});

test("maps encrypted PDF parse errors to an actionable message", () => {
  const error = mapParseError({ name: "PasswordException" });
  assert.equal(error.code, "PDF_ENCRYPTED");
  assert.match(error.message, /password-protected/);
});

test("enforces the brief_text length limit", () => {
  assert.equal(validateExtractedText("  short brief  "), "short brief");
  assert.throws(() => validateExtractedText("x".repeat(MAX_BRIEF_TEXT_LENGTH + 1)), (error) =>
    error.code === "PDF_TEXT_TOO_LONG" && error.status === 413
  );
});
