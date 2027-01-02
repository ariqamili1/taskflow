const router = require("express").Router();
const prisma = require("../db");
const { HttpError, asyncHandler } = require("../errors");

async function currentUser(userId) {
  const me = await prisma.user.findUnique({ where: { id: userId } });
  if (!me) throw new HttpError(401, "User no longer exists");
  return me;
}

// Pending invitations addressed to the logged-in user's email.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const me = await currentUser(req.userId);
    const list = await prisma.invitation.findMany({
      where: { email: me.email, status: "PENDING" },
      include: { workspace: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(list);
  }),
);

// Accept in ONE transaction. Any error thrown inside rolls everything back.
router.post(
  "/:id/accept",
  asyncHandler(async (req, res) => {
    const me = await currentUser(req.userId);

    const membership = await prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { id: req.params.id },
      });
      if (!invitation || invitation.email !== me.email) {
        throw new HttpError(404, "Invitation not found");
      }

      // Row lock: accepts for the same workspace are processed one at a time.
      await tx.$queryRaw`
        SELECT id FROM "Workspace"
        WHERE id = ${invitation.workspaceId} FOR UPDATE`;

      // Check and change the status in one step, so accept and decline
      // can never both succeed.
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, status: "PENDING" },
        data: { status: "ACCEPTED" },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "Invitation is no longer pending");
      }

      const workspace = await tx.workspace.findUnique({
        where: { id: invitation.workspaceId },
      });
      const used = await tx.membership.count({
        where: { workspaceId: invitation.workspaceId },
      });
      if (used >= workspace.seatLimit) {
        throw new HttpError(409, "Workspace is full");
      }

      return tx.membership.create({
        data: {
          workspaceId: invitation.workspaceId,
          userId: me.id,
          role: invitation.role,
        },
      });
    });

    res.status(201).json(membership);
  }),
);

// Decline: only a PENDING invitation addressed to me can change.
router.post(
  "/:id/decline",
  asyncHandler(async (req, res) => {
    const me = await currentUser(req.userId);
    const result = await prisma.invitation.updateMany({
      where: { id: req.params.id, email: me.email, status: "PENDING" },
      data: { status: "DECLINED" },
    });
    if (result.count === 0) throw new HttpError(404, "Invitation not found");
    res.status(204).end();
  }),
);

module.exports = router;
