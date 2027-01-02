const express = require("express");
const jwt = require("jsonwebtoken");
const { createProxyMiddleware } = require("http-proxy-middleware");

const REQUIRED = [
  "JWT_SECRET",
  "INTERNAL_TOKEN",
  "IDENTITY_URL",
  "COLLAB_URL",
  "NOTIFICATION_URL",
];
for (const name of REQUIRED) {
  if (!process.env[name]) throw new Error(`${name} must be set`);
}

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "gateway";

app.get("/health", (req, res) => res.json({ service: SERVICE, status: "ok" }));

function authenticate(req, res, next) {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) {
    return res.status(401).json({ error: "Missing token" });
  }
  try {
    req.userId = jwt.verify(token, process.env.JWT_SECRET).sub;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}

const proxyTo = (target) =>
  createProxyMiddleware({
    target,
    changeOrigin: true,
    onProxyReq: (proxyReq, req) => {
      proxyReq.removeHeader("x-user-id");
      if (req.userId) proxyReq.setHeader("x-user-id", req.userId);
      proxyReq.setHeader("x-internal-token", process.env.INTERNAL_TOKEN);
    },
    onError: (err, req, res) => {
      console.error("Proxy error:", err.message);
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Service unavailable" }));
    },
  });

const identity = proxyTo(process.env.IDENTITY_URL);
const collaboration = proxyTo(process.env.COLLAB_URL);
const notification = proxyTo(process.env.NOTIFICATION_URL);

app.use("/auth", identity);
app.use("/workspaces", authenticate, identity);
app.use("/invitations", authenticate, identity);
app.use("/projects", authenticate, collaboration);
app.use("/tasks", authenticate, collaboration);
app.use("/notifications", authenticate, notification);

app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
