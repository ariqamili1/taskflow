# TaskFlow API (through the gateway, http://localhost:8080)

## Public

| Method | Path           | Description                  |
| ------ | -------------- | ---------------------------- |
| POST   | /auth/register | Create an account            |
| POST   | /auth/login    | Returns a JWT (valid 1 hour) |

## Authenticated (header `Authorization: Bearer <token>`)

| Method | Path                            | Role         | Description                                   |
| ------ | ------------------------------- | ------------ | --------------------------------------------- |
| POST   | /workspaces                     | any user     | Create a workspace; creator becomes OWNER     |
| GET    | /workspaces                     | any user     | List my workspaces with my role               |
| GET    | /workspaces/:id/members         | any member   | Members and seat usage                        |
| DELETE | /workspaces/:id/members/:userId | OWNER, ADMIN | Remove a member (admins only remove members)  |
| POST   | /workspaces/:id/invitations     | OWNER, ADMIN | Invite by email (only OWNER can invite ADMIN) |
| GET    | /workspaces/:id/invitations     | OWNER, ADMIN | List invitations                              |
| GET    | /invitations                    | any user     | Pending invitations sent to my email          |
| POST   | /invitations/:id/accept         | invited user | Join the workspace (seat limit enforced)      |
| POST   | /invitations/:id/decline        | invited user | Decline the invitation                        |

## Security rules

- Only the gateway is public. It verifies the JWT and forwards the user id
  in `x-user-id`, plus a secret `x-internal-token`.
- Services reject calls without the internal token.
- Not a member of a workspace: `404` (its existence is not revealed).
- Wrong role: `403`.

## Concurrency: the seat limit

Accepting an invitation runs in one database transaction. The workspace row
is locked with `SELECT ... FOR UPDATE`, then seats are counted and the
membership is created. Concurrent accepts for the same workspace queue behind
the lock, so with 1 free seat and 3 simultaneous accepts, exactly one gets
`201` and the others get `409 Workspace is full`.

## Projects and tasks

| Method | Path                   | Who            | Description                           |
| ------ | ---------------------- | -------------- | ------------------------------------- |
| POST   | /projects              | OWNER, ADMIN   | Create a project                      |
| GET    | /projects?workspaceId= | member         | Projects I belong to                  |
| POST   | /projects/:id/members  | OWNER, ADMIN   | Add a member to a project             |
| GET    | /projects/:id/tasks    | project member | List tasks                            |
| POST   | /projects/:id/tasks    | project member | Create a task (needs Idempotency-Key) |
| PATCH  | /tasks/:id             | project member | Edit (needs current `version`)        |
| POST   | /tasks/:id/claim       | project member | Claim (needs Idempotency-Key)         |
