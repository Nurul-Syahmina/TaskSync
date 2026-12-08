module.exports = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "PDF file is too large. Maximum file size is 10 MB." });
  }
  if (err.code === "LIMIT_UNEXPECTED_FILE") {
    return res.status(400).json({ error: 'Unexpected upload field. Use the "pdf" field.' });
  }
  if (err.name === "MulterError") {
    return res.status(400).json({ error: "The uploaded file could not be accepted." });
  }
  if (err.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ error: "A record with that value already exists" });
  }
  if (err.code === "ER_NO_REFERENCED_ROW_2") {
    return res.status(400).json({ error: "A referenced record does not exist" });
  }
  console.error(err);
  res.status(err.status || 500).json({
    error: err.status ? err.message : "Internal server error"
  });
};
