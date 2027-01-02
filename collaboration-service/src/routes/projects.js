const router = require("express").Router();
const { z } = require("zod");
const prisma = require("../db");
const { HttpError, asyncHandler, parse } = require("../errors");
const access = require("../access");
const { idempotent } = require("../idempotency");
const { addEvent } = require("../outbox");

const projectSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(500).default(""),
  isOpen: z.boolean().default(true),
});

const taskSchema = z.object({
  title: z.string().trim().min(2).max(120),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
  assigneeId: z.string().uuid().nullable().default(null),
  dueDate: z.coerce.date().optional(),
});

const requireManager = (membership) => {
  if (membership.role === "MEMBER") {
    throw new HttpError(403, "Insufficient role");
  }
};

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = parse(projectSchema, req.body);
    const project = await prisma.$transaction(async (tx) => {
      await access.lockWorkspace(tx, data.workspaceId);
      requireManager(
        await access.workspaceMember(tx, data.workspaceId, req.userId),
      );
      const members = data.isOpen
        ? await tx.membership.findMany({
            where: { workspaceId: data.workspaceId },
          })
        : [{ userId: req.userId }];
      return tx.project.create({
        data: {
          ...data,
          members: { create: members.map((m) => ({ userId: m.userId })) },
        },
      });
    });
    res.status(201).json(project);
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const workspaceId = String(req.query.workspaceId || "");
    await access.workspaceMember(prisma, workspaceId, req.userId);
    res.json(
      await prisma.project.findMany({
        where: { workspaceId, members: { some: { userId: req.userId } } },
        orderBy: { createdAt: "asc" },
      }),
    );
  }),
);

// Owner or Admin adds a workspace member to a project.
router.post(
  "/:id/members",
  asyncHandler(async (req, res) => {
    const { userId } = parse(z.object({ userId: z.string().uuid() }), req.body);
    await prisma.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: req.params.id },
      });
      if (!project) throw new HttpError(404, "Project not found");
      await access.lockWorkspace(tx, project.workspaceId);
      requireManager(
        await access.workspaceMember(tx, project.workspaceId, req.userId),
      );
      await access.workspaceMember(tx, project.workspaceId, userId);
      await tx.projectMember.createMany({
        data: [{ projectId: project.id, userId }],
        skipDuplicates: true,
      });
    });
    res.status(204).end();
  }),
);

router.get(
  "/:id/tasks",
  asyncHandler(async (req, res) => {
    const projectId = req.params.id;
    if (!(await access.isProjectMember(prisma, projectId, req.userId))) {
      throw new HttpError(404, "Project not found");
    }
    res.json(
      await prisma.task.findMany({
        where: { projectId },
        orderBy: { createdAt: "asc" },
      }),
    );
  }),
);

router.post(
  "/:id/tasks",
  asyncHandler(async (req, res) => {
    const data = parse(taskSchema, req.body);
    const result = await idempotent(req, async (tx) => {
      const project = await access.lockProject(tx, req.params.id, req.userId);
      const { assigneeId } = data;
      if (
        assigneeId &&
        !(await access.isProjectMember(tx, project.id, assigneeId))
      ) {
        throw new HttpError(400, "Assignee is not a project member");
      }
      const task = await tx.task.create({
        data: { ...data, projectId: project.id },
      });
      if (assigneeId && assigneeId !== req.userId) {
        await addEvent(tx, "task.assigned", {
          workspaceId: project.workspaceId,
          taskId: task.id,
          title: task.title,
          assigneeId,
          actorId: req.userId,
        });
      }
      return { status: 201, body: task };
    });
    res.status(result.status).json(result.body);
  }),
);

module.exports = router;
