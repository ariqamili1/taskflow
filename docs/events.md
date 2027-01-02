# Events

Exchange: `taskflow.events` (topic, durable)

| Event          | Published by | Data                      | Consumer queue       |
| -------------- | ------------ | ------------------------- | -------------------- |
| member.joined  | Identity     | workspaceId, userId, role | collaboration.events |
| member.removed | Identity     | workspaceId, userId       | collaboration.events |

Message format: `{ id, type, occurredAt, data }`

Events are written to the Outbox table in the same transaction as the change.
A relay publishes them and marks them sent after the broker confirms.
Delivery is at-least-once, so consumers must skip duplicate `id`s.
The relay assumes a single Identity instance.
