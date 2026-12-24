const prisma = require("./db");
const { HttpError, asyncHandler } = require("./errors");

// Only the gateway knows this token, so direct calls are rejected.
function internalOnly(req, res, next) {
  if (req.headers["x-internal-token"] !== process.env.INTERNAL_TOKEN) {
    return next(new HttpError(403, "Internal calls only"));
  }
  next();
}

// The gateway sets x-user-id after verifying the JWT.
function requireUser(req, res, next) {
  const id = req.headers["x-user-id"];
  if (!id) return next(new HttpError(401, "Not authenticated"));
  req.userId = id;
  next();
}

const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const msg = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    return next(new HttpError(400, msg));
  }
  req.body = result.data;
  next();
};

// Checks the caller's role in the workspace given by :id
const requireRole = (...roles) =>
  asyncHandler(async (req, res, next) => {
    const membership = await prisma.membership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: req.params.id, userId: req.userId },
      },
    });
    if (!membership) throw new HttpError(404, "Workspace not found");
    if (roles.length && !roles.includes(membership.role)) {
      throw new HttpError(403, "Insufficient role");
    }
    req.membership = membership;
    next();
  });

module.exports = { internalOnly, requireUser, validate, requireRole };
