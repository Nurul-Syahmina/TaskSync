const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const STORAGE_DIR = path.resolve(__dirname, "../../storage/assignments");

function validatePdf(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 10) return false;
  // PDF headers must appear near the start. Requiring %%EOF near the end
  // rejects files that only rename an image or text file to .pdf.
  const header = buffer.subarray(0, Math.min(buffer.length, 1024)).toString("latin1");
  const tail = buffer.subarray(Math.max(0, buffer.length - 1024)).toString("latin1");
  return header.includes("%PDF-") && tail.includes("%%EOF");
}

function safeOriginalName(filename) {
  const base = path.basename(String(filename || "assignment.pdf").replace(/\\/g, "/"));
  const safe = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255);
  return safe || "assignment.pdf";
}

function getAssignmentPdfPath(assignmentId) {
  // Only numeric IDs are allowed into this path; never use user-provided names.
  if (!/^\d+$/.test(String(assignmentId))) throw new Error("Invalid assignment ID");
  return path.join(STORAGE_DIR, `assignment-${assignmentId}.pdf`);
}

async function saveAssignmentPdf(assignmentId, buffer, saveMetadata) {
  const destination = getAssignmentPdfPath(assignmentId);
  await fs.mkdir(STORAGE_DIR, { recursive: true });
  const temporary = `${destination}.${crypto.randomUUID()}.tmp`;
  const backup = `${destination}.${crypto.randomUUID()}.bak`;
  let hadPreviousFile = false;
  let wroteNewFile = false;
  let metadataSaved = false;
  try {
    await fs.writeFile(temporary, buffer, { flag: "wx", mode: 0o600 });
    try {
      await fs.rename(destination, backup);
      hadPreviousFile = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await fs.rename(temporary, destination);
    wroteNewFile = true;
    if (saveMetadata) await saveMetadata();
    metadataSaved = true;
  } finally {
    await fs.rm(temporary, { force: true });
    if (!metadataSaved && wroteNewFile) await fs.rm(destination, { force: true });
    if (hadPreviousFile) {
      if (!metadataSaved) await fs.rename(backup, destination);
      else await fs.rm(backup, { force: true });
    }
  }
  return destination;
}

module.exports = { validatePdf, safeOriginalName, getAssignmentPdfPath, saveAssignmentPdf };
