const express = require("express");
const { startConsumer } = require("./consumer");

if (!process.env.RABBITMQ_URL) throw new Error("RABBITMQ_URL must be set");

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "collaboration-service";

app.get("/health", (req, res) => res.json({ service: SERVICE, status: "ok" }));

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
startConsumer();
