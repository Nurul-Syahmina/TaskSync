require("dotenv").config();
const app = require("./app");
const db = require("./config/db");

const port = Number(process.env.PORT || 4000);
async function start() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be configured and at least 32 characters long");
  }
  const connection = await db.getConnection();
  await connection.ping();
  connection.release();
  app.listen(port, () => console.log(`TaskSync API listening on port ${port}`));
}
start().catch((error) => {
  console.error("Failed to start TaskSync API:", error.message);
  process.exit(1);
});
