const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const auth = require("./middleware/auth");
const errorHandler = require("./middleware/errorHandler");

const app = express();
app.use(helmet());
app.use(cors({
  origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",") : true,
  credentials: true
}));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false }));

app.get("/api/health", (req, res) => res.json({ status: "ok", service: "tasksync-api" }));
app.use("/api/auth", require("./routes/auth"));
app.use("/api/teams", auth, require("./routes/teams"));
app.use("/api/assignments", auth, require("./routes/assignments"));
app.use("/api/allocation", auth, require("./routes/allocation"));
app.use("/api/tasks", auth, require("./routes/tasks"));
app.use("/api/replanning", auth, require("./routes/replanning"));

app.use((req, res) => res.status(404).json({ error: "Route not found" }));
app.use(errorHandler);
module.exports = app;
