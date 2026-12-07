const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validatePdf,
  safeOriginalName,
  getAssignmentPdfPath
} = require("../src/services/pdfUpload");

test("accepts a PDF signature and end marker even when its filename is untrusted", () => {
  const pdf = Buffer.from("%PDF-1.7\nexample document\n%%EOF\n");
  assert.equal(validatePdf(pdf), true);
});

test("rejects non-PDF content even if a client labels it as a PDF", () => {
  assert.equal(validatePdf(Buffer.from("not a pdf")), false);
});

test("sanitizes an original filename for display", () => {
  assert.equal(safeOriginalName("..\\private\\brief.pdf"), "brief.pdf");
});

test("uses only the numeric assignment ID for the stored file path", () => {
  assert.match(getAssignmentPdfPath(42), /assignment-42\.pdf$/);
  assert.throws(() => getAssignmentPdfPath("..\\outside"), /Invalid assignment ID/);
});
