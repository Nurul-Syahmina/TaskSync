const multer = require("multer");

// Keep the file in memory until its PDF signature is checked. The size limit
// prevents large requests from consuming excessive memory.
module.exports = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }
}).single("pdf");
