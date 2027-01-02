# Notifications

Notification consumes `task.*` events from `notification.events`.
The event id and the notification are saved in one transaction (inbox),
so redelivered messages are ignored.

| Method | Path                    | Description                    |
| ------ | ----------------------- | ------------------------------ |
| GET    | /notifications          | Latest 50 and the unread count |
| POST   | /notifications/read-all | Mark all as read               |
