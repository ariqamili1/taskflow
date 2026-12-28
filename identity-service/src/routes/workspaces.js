const router = require("express").Router();
const { z } = require("zod");
const prisma = require("../db");
const { HttpError, asyncHandler } = require("../errors");
const { validate, requireRole } = require("../middleware");

const createSchema = z.object({
  name: z.string().trim().min(2).max(60),
});

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
});

// Create a workspace. The creator becomes OWNER.
// The nested create runs as one atomic operation.
router.post(
  "/",
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const workspace = await prisma.workspace.create({
      data: {
        name: req.body.name,
        ownerId: req.userId,
        memberships: { create: { userId: req.userId, role: "OWNER" } },
      },
    });
    res.status(201).json(workspace);
  }),
);

// List the workspaces I belong to, with my role in each.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const memberships = await prisma.membership.findMany({
      where: { userId: req.userId },
      include: { workspace: true },
      orderBy: { createdAt: "asc" },
    });
    res.json(memberships.map((m) => ({ ...m.workspace, role: m.role })));
  }),
);

// Members and seat usage. Any member of the workspace can see this.
router.get(
  "/:id/members",
  requireRole(),
  asyncHandler(async (req, res) => {
    const workspace = await prisma.workspace.findUnique({
      where: { id: req.params.id },
    });
    const members = await prisma.membership.findMany({
      where: { workspaceId: req.params.id },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json({
      seatLimit: workspace.seatLimit,
      used: members.length,
      members: members.map((m) => ({
        ...m.user,
        role: m.role,
        joinedAt: m.createdAt,
      })),
    });
  }),
);

// Remove a member. Owner removes anyone except the owner.
// An Admin can only remove Members.
router.delete(
  "/:id/members/:userId",
  requireRole("OWNER", "ADMIN"),
  asyncHandler(async (req, res) => {
    const target = await prisma.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: req.params.id,
          userId: req.params.userId,
        },
      },
    });
    if (!target) throw new HttpError(404, "Member not found");
    if (target.role === "OWNER") {
      throw new HttpError(403, "The owner cannot be removed");
    }
    if (target.role === "ADMIN" && req.membership.role !== "OWNER") {
      throw new HttpError(403, "Only the owner can remove an admin");
    }
    await prisma.membership.delete({ where: { id: target.id } });
    res.status(204).end();
  }),
);

// Send an invitation. Owner or Admin; only the Owner can invite admins.
router.post(
  "/:id/invitations",
  requireRole("OWNER", "ADMIN"),
  validate(inviteSchema),
  asyncHandler(async (req, res) => {
    const { email, role } = req.body;
    if (role === "ADMIN" && req.membership.role !== "OWNER") {
      throw new HttpError(403, "Only the owner can invite admins");
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      const existing = await prisma.membership.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: req.params.id,
            userId: user.id,
          },
        },
      });
      if (existing) throw new HttpError(409, "Already a member");
    }

    const pending = await prisma.invitation.findFirst({
      where: { workspaceId: req.params.id, email, status: "PENDING" },
    });
    if (pending) throw new HttpError(409, "An invitation is already pending");

    const invitation = await prisma.invitation.create({
      data: {
        workspaceId: req.params.id,
        email,
        role,
        invitedById: req.userId,
      },
    });
    res.status(201).json(invitation);
  }),
);

// Invitations of this workspace. Owner or Admin.
router.get(
  "/:id/invitations",
  requireRole("OWNER", "ADMIN"),
  asyncHandler(async (req, res) => {
    const list = await prisma.invitation.findMany({
      where: { workspaceId: req.params.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(list);
  }),
);

module.exports = router;
