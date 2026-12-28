const router = require("express").Router();
const prisma = require("../db");
const { HttpError, asyncHandler } = require("../errors");

// Pending invitations addressed to the logged-in user's email.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const me = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!me) throw new HttpError(401, "User no longer exists");

    const list = await prisma.invitation.findMany({
      where: { email: me.email, status: "PENDING" },
      include: { workspace: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(list);
  }),
);

// Accept an invitation in ONE database transaction.
// The workspace row is locked first, so concurrent accepts for the same
// workspace are processed one at a time and the seat limit cannot be exceeded.
router.post(
  "/:id/accept",
  asyncHandler(async (req, res) => {
    const me = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!me) throw new HttpError(401, "User no longer exists");

    const membership = await prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { id: req.params.id },
      });
      // Same answer for "does not exist" and "not yours": no information leak.
      if (!invitation || invitation.email !== me.email) {
        throw new HttpError(404, "Invitation not found");
      }

      // Row lock: other accepts for this workspace wait here until we commit.
      const rows = await tx.$queryRaw`
        SELECT "seatLimit" FROM "Workspace"
        WHERE id = ${invitation.workspaceId} FOR UPDATE`;
      if (rows.length === 0) throw new HttpError(404, "Workspace not found");
      const seatLimit = rows[0].seatLimit;

      // Re-read the status AFTER taking the lock, so a request that waited
      // behind another accept of the same invitation sees the new status.
      const current = await tx.invitation.findUnique({
        where: { id: invitation.id },
      });
      if (current.status !== "PENDING") {
        throw new HttpError(409, "Invitation is no longer pending");
      }

      const used = await tx.membership.count({
        where: { workspaceId: invitation.workspaceId },
      });
      if (used >= seatLimit) throw new HttpError(409, "Workspace is full");

      const created = await tx.membership.create({
        data: {
          workspaceId: invitation.workspaceId,
          userId: me.id,
          role: invitation.role,
        },
      });
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: "ACCEPTED" },
      });
      return created;
    });

    res.status(201).json(membership);
  }),
);

// Decline an invitation.
router.post(
  "/:id/decline",
  asyncHandler(async (req, res) => {
    const me = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!me) throw new HttpError(401, "User no longer exists");

    // Conditional update: only a PENDING invitation addressed to me changes.
    const result = await prisma.invitation.updateMany({
      where: { id: req.params.id, email: me.email, status: "PENDING" },
      data: { status: "DECLINED" },
    });
    if (result.count === 0) throw new HttpError(404, "Invitation not found");
    res.status(204).end();
  }),
);

module.exports = router;
