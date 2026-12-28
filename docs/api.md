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

## Security rules

- Only the gateway is public. It verifies the JWT and forwards the user id
  in `x-user-id`, plus a secret `x-internal-token`.
- Services reject calls without the internal token.
- Not a member of a workspace: `404` (its existence is not revealed).
- Wrong role: `403`.
