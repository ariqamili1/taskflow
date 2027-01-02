# Events

Exchange: `taskflow.events` (topic, durable)

| Event          | Published by | Data                      | Consumer queue       |
| -------------- | ------------ | ------------------------- | -------------------- |
| member.joined  | Identity     | workspaceId, userId, role | collaboration.events |
| member.removed | Identity     | workspaceId, userId       | collaboration.events |

Message format: `{ id, type, occurredAt, data }`

## Publishing (outbox)

Events are written to the Outbox table in the same transaction as the change.
A relay publishes them and marks them sent after the broker confirms.
The relay assumes a single Identity instance.

## Consuming (inbox)

Delivery is at-least-once. Collaboration saves the event id and applies the
change in one transaction, then acknowledges. Duplicate ids are skipped.
Temporary failures are retried; invalid messages go to `taskflow.dead`.

## Task events

| Event               | Published by  | Data                                            | Consumer queue      |
| ------------------- | ------------- | ----------------------------------------------- | ------------------- |
| task.assigned       | Collaboration | workspaceId, taskId, title, assigneeId, actorId | notification.events |
| task.status_changed | Collaboration | same, plus status                               | notification.events |
