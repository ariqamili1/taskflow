const router = require("express").Router();
const { z } = require("zod");
const prisma = require("../db");
const { HttpError, asyncHandler, parse } = require("../errors");
const access = require("../access");
const { idempotent } = require("../idempotency");
const { addEvent } = require("../outbox");

const updateSchema = z.object({
  version: z.number().int().positive(),
  title: z.string().trim().min(2).max(120).optional(),
  status: z.enum(["TODO", "IN_PROGRESS", "DONE"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
});

async function findTask(db, id) {
  const task = await db.task.findUnique({ where: { id } });
  if (!task) throw new HttpError(404, "Task not found");
  return task;
}

// Optimistic locking: the update applies only if the version is unchanged.
router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { version, ...changes } = parse(updateSchema, req.body);
    const updated = await prisma.$transaction(async (tx) => {
      const task = await findTask(tx, req.params.id);
      const project = await access.lockProject(tx, task.projectId, req.userId);
      const { assigneeId } = changes;
      if (
        assigneeId &&
        !(await access.isProjectMember(tx, project.id, assigneeId))
      ) {
        throw new HttpError(400, "Assignee is not a project member");
      }

      const result = await tx.task.updateMany({
        where: { id: task.id, version },
        data: { ...changes, version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw new HttpError(
          409,
          "Task was changed by someone else. Reload it.",
        );
      }

      const fresh = await findTask(tx, task.id);
      const base = {
        workspaceId: project.workspaceId,
        taskId: fresh.id,
        title: fresh.title,
        assigneeId: fresh.assigneeId,
        actorId: req.userId,
      };
      const notify = fresh.assigneeId && fresh.assigneeId !== req.userId;
      if (notify && fresh.assigneeId !== task.assigneeId) {
        await addEvent(tx, "task.assigned", base);
      }
      if (notify && fresh.status !== task.status) {
        await addEvent(tx, "task.status_changed", {
          ...base,
          status: fresh.status,
        });
      }
      return fresh;
    });
    res.json(updated);
  }),
);

// First project member to claim an unassigned task gets it.
router.post(
  "/:id/claim",
  asyncHandler(async (req, res) => {
    const result = await idempotent(req, async (tx) => {
      const task = await findTask(tx, req.params.id);
      await access.lockProject(tx, task.projectId, req.userId);
      const claimed = await tx.task.updateMany({
        where: { id: task.id, assigneeId: null },
        data: { assigneeId: req.userId, version: { increment: 1 } },
      });
      if (claimed.count === 0) {
        throw new HttpError(409, "Task is already claimed");
      }
      return { status: 200, body: await findTask(tx, task.id) };
    });
    res.status(result.status).json(result.body);
  }),
);

module.exports = router;
