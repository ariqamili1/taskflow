const express = require("express");
const { HttpError } = require("./errors");
const { startConsumer } = require("./consumer");
const { startRelay } = require("./relay");

for (const name of ["INTERNAL_TOKEN", "RABBITMQ_URL"]) {
  if (!process.env[name]) throw new Error(`${name} must be set`);
}

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "collaboration-service";

app.use(express.json());
app.get("/health", (req, res) => res.json({ service: SERVICE, status: "ok" }));

// Only calls from the gateway, with a verified user id.
app.use((req, res, next) => {
  if (req.headers["x-internal-token"] !== process.env.INTERNAL_TOKEN) {
    return next(new HttpError(403, "Internal calls only"));
  }
  req.userId = req.headers["x-user-id"];
  if (!req.userId) return next(new HttpError(401, "Not authenticated"));
  next();
});

app.use("/projects", require("./routes/projects"));
app.use("/tasks", require("./routes/tasks"));
app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON" });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
startConsumer();
startRelay();
