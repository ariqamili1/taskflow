const express = require("express");
const jwt = require("jsonwebtoken");
const { createProxyMiddleware } = require("http-proxy-middleware");

if (!process.env.JWT_SECRET || !process.env.INTERNAL_TOKEN) {
  throw new Error("JWT_SECRET and INTERNAL_TOKEN must be set");
}
if (!process.env.IDENTITY_URL) {
  throw new Error("IDENTITY_URL must be set");
}

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "gateway";

// Do not add express.json() here: the proxy must forward the raw body.

app.get("/health", (req, res) => res.json({ service: SERVICE, status: "ok" }));

// Verifies the JWT and remembers the user id it contains.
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

const identityProxy = createProxyMiddleware({
  target: process.env.IDENTITY_URL,
  changeOrigin: true,
  onProxyReq: (proxyReq, req) => {
    // Never trust a user id sent by the client: drop it, then set the verified one.
    proxyReq.removeHeader("x-user-id");
    if (req.userId) proxyReq.setHeader("x-user-id", req.userId);
    // Only the gateway knows this token, so services reject direct calls.
    proxyReq.setHeader("x-internal-token", process.env.INTERNAL_TOKEN);
  },
  onError: (err, req, res) => {
    console.error("Proxy error:", err.message);
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Service unavailable" }));
  },
});

app.use("/auth", identityProxy); // public: register and login
app.use("/workspaces", authenticate, identityProxy); // needs a valid JWT
app.use("/invitations", authenticate, identityProxy); // needs a valid JWT

app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
