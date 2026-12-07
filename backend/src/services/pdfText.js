const { PDFParse } = require("pdf-parse");

const MAX_BRIEF_TEXT_LENGTH = 200000;

class PdfTextError extends Error {
  constructor(message, status = 422, code = "PDF_TEXT_INVALID") {
    super(message);
    this.name = "PdfTextError";
    this.status = status;
    this.code = code;
  }
}

function mapParseError(error) {
  if (error?.name === "PasswordException" || error?.name === "PdfPasswordException") {
    return new PdfTextError(
      "This PDF is encrypted or password-protected. Remove the password and upload it again.",
      422,
      "PDF_ENCRYPTED"
    );
  }
  return new PdfTextError(
    "The PDF is malformed or could not be read. Please export or save it as a new PDF and try again.",
    422,
    "PDF_UNREADABLE"
  );
}

function validateExtractedText(value) {
  const text = String(value || "").trim();
  if (!text) {
    throw new PdfTextError(
      "No selectable text was found. The PDF may be blank or scanned; OCR is not supported yet.",
      422,
      "PDF_NO_TEXT"
    );
  }
  if (text.length > MAX_BRIEF_TEXT_LENGTH) {
    throw new PdfTextError(
      `Extracted text exceeds the ${MAX_BRIEF_TEXT_LENGTH.toLocaleString()} character limit. Upload a shorter brief.`,
      413,
      "PDF_TEXT_TOO_LONG"
    );
  }
  return text;
}

async function extractPdfText(buffer) {
  let parser;
  try {
    parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    // `result.text` also contains generated page labels (for example, "-- 1 of 2 --").
    // Use the page text fields so an otherwise blank/scanned document is detected as empty.
    const pageText = Array.isArray(result.pages)
      ? result.pages.map((page) => page.text || "").join("\n")
      : result.text;
    return validateExtractedText(pageText);
  } catch (error) {
    if (error instanceof PdfTextError) throw error;
    throw mapParseError(error);
  } finally {
    if (parser) await parser.destroy().catch(() => {});
  }
}

module.exports = { extractPdfText, validateExtractedText, MAX_BRIEF_TEXT_LENGTH, PdfTextError, mapParseError };
