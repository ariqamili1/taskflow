const express = require("express");
const { HttpError } = require("./errors");
const { internalOnly } = require("./middleware");

if (!process.env.JWT_SECRET || !process.env.INTERNAL_TOKEN) {
  throw new Error("JWT_SECRET and INTERNAL_TOKEN must be set");
}

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "identity-service";

app.use(express.json());

app.get("/health", (req, res) => res.json({ service: SERVICE, status: "ok" }));

app.use(internalOnly);
app.use("/auth", require("./routes/auth"));

app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON" });
  }
  if (err.code === "P2002") {
    return res.status(409).json({ error: "Already exists" });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
