const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "service";

app.get("/health", (req, res) => {
  res.json({ service: SERVICE, status: "ok" });
});

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
