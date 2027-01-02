const express = require("express");
const prisma = require("./db");
const { startConsumer } = require("./consumer");

for (const name of ["INTERNAL_TOKEN", "RABBITMQ_URL"]) {
  if (!process.env[name]) throw new Error(`${name} must be set`);
}

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = process.env.SERVICE_NAME || "notification-service";

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

app.get("/health", (req, res) => res.json({ service: SERVICE, status: "ok" }));

app.use((req, res, next) => {
  if (req.headers["x-internal-token"] !== process.env.INTERNAL_TOKEN) {
    return res.status(403).json({ error: "Internal calls only" });
  }
  req.userId = req.headers["x-user-id"];
  if (!req.userId) return res.status(401).json({ error: "Not authenticated" });
  next();
});

// My latest notifications and the unread count.
app.get(
  "/notifications",
  asyncHandler(async (req, res) => {
    const where = { userId: req.userId };
    const [unread, items] = await Promise.all([
      prisma.notification.count({ where: { ...where, readAt: null } }),
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);
    res.json({ unread, items });
  }),
);

app.post(
  "/notifications/read-all",
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.userId, readAt: null },
      data: { readAt: new Date() },
    });
    res.status(204).end();
  }),
);

app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
startConsumer();
