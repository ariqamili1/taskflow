const crypto = require("crypto");
const prisma = require("./db");
const { HttpError } = require("./errors");

// The key, the change and the stored response commit together.
// A second request with the same key waits on the insert, then gets
// the stored response.
async function idempotent(req, work) {
  const key = req.headers["idempotency-key"];
  if (!key || key.length > 100) {
    throw new HttpError(400, "Idempotency-Key header is required");
  }
  const requestHash = crypto
    .createHash("sha256")
    .update(`${req.method} ${req.originalUrl} ${JSON.stringify(req.body)}`)
    .digest("hex");
  const userId = req.userId;

  return prisma.$transaction(async (tx) => {
    const inserted = await tx.idempotencyKey.createMany({
      data: [{ userId, key, requestHash }],
      skipDuplicates: true,
    });
    const where = { userId_key: { userId, key } };

    if (inserted.count === 0) {
      const saved = await tx.idempotencyKey.findUnique({ where });
      if (saved.requestHash !== requestHash) {
        throw new HttpError(422, "Key was already used for another request");
      }
      return { status: saved.status, body: saved.response };
    }

    const result = await work(tx);
    await tx.idempotencyKey.update({
      where,
      data: {
        status: result.status,
        response: JSON.parse(JSON.stringify(result.body)),
      },
    });
    return result;
  });
}

module.exports = { idempotent };
