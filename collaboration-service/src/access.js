const { HttpError } = require("./errors");

// Serializes changes within one workspace until the transaction ends.
const lockWorkspace = (tx, workspaceId) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;

async function workspaceMember(db, workspaceId, userId) {
  const membership = await db.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!membership) throw new HttpError(404, "Workspace not found");
  return membership;
}

const isProjectMember = async (db, projectId, userId) =>
  Boolean(
    await db.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
    }),
  );

// Locks the workspace first, then checks, so the answer cannot go stale.
async function lockProject(tx, projectId, userId) {
  const project = await tx.project.findUnique({ where: { id: projectId } });
  if (!project) throw new HttpError(404, "Project not found");
  await lockWorkspace(tx, project.workspaceId);
  if (!(await isProjectMember(tx, projectId, userId))) {
    throw new HttpError(404, "Project not found");
  }
  return project;
}

module.exports = {
  lockWorkspace,
  workspaceMember,
  isProjectMember,
  lockProject,
};
