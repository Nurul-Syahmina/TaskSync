module.exports = (err, req, res, next) => {
  if (res.headersSent) return next(err);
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
