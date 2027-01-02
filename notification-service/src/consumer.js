const amqp = require("amqplib");
const { z } = require("zod");
const prisma = require("./db");

const EXCHANGE = "taskflow.events";
const DEAD_EXCHANGE = "taskflow.dlx";
const QUEUE = "notification.events";

const eventSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(["task.assigned", "task.status_changed"]),
  data: z.object({
    taskId: z.string().uuid(),
    title: z.string(),
    assigneeId: z.string().uuid(),
    status: z.enum(["TODO", "IN_PROGRESS", "DONE"]).optional(),
  }),
});

const messageFor = ({ type, data }) =>
  type === "task.assigned"
    ? `You were assigned "${data.title}"`
    : `"${data.title}" is now ${data.status}`;

async function apply(event) {
  await prisma.$transaction(async (tx) => {
    const inbox = await tx.processedMessage.createMany({
      data: [{ id: event.id }],
      skipDuplicates: true,
    });
    if (inbox.count === 0) {
      console.log(`Duplicate skipped: ${event.id}`);
      return;
    }
    await tx.notification.create({
      data: {
        userId: event.data.assigneeId,
        type: event.type,
        message: messageFor(event),
        taskId: event.data.taskId,
      },
    });
    console.log(`Stored ${event.type} for user ${event.data.assigneeId}`);
  });
}

async function handle(channel, msg) {
  let event;
  try {
    event = eventSchema.parse(JSON.parse(msg.content.toString()));
  } catch (err) {
    console.error("Invalid message, sent to dead-letter queue:", err.message);
    return channel.nack(msg, false, false);
  }

  try {
    await apply(event);
    channel.ack(msg);
  } catch (err) {
    console.error("Processing failed, will retry:", err.message);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    channel.nack(msg, false, true);
  }
}

async function startConsumer() {
  let connection;
  try {
    connection = await amqp.connect(process.env.RABBITMQ_URL);
    connection.on("error", (err) => console.error("RabbitMQ:", err.message));
    connection.on("close", () => setTimeout(startConsumer, 3000));

    const channel = await connection.createChannel();
    channel.on("error", (err) => console.error("Channel:", err.message));
    channel.on("close", () => connection.close().catch(() => {}));

    await channel.assertExchange(EXCHANGE, "topic", { durable: true });
    await channel.assertExchange(DEAD_EXCHANGE, "fanout", { durable: true });
    await channel.assertQueue("taskflow.dead", { durable: true });
    await channel.bindQueue("taskflow.dead", DEAD_EXCHANGE, "");
    await channel.assertQueue(QUEUE, {
      durable: true,
      deadLetterExchange: DEAD_EXCHANGE,
    });
    await channel.bindQueue(QUEUE, EXCHANGE, "task.*");

    await channel.prefetch(1);
    await channel.consume(QUEUE, (msg) => {
      if (!msg) return connection.close().catch(() => {});
      handle(channel, msg).catch((err) => console.error(err.message));
    });
    console.log(`Consuming ${QUEUE}`);
  } catch (err) {
    console.error("Consumer start failed:", err.message);
    if (connection) connection.close().catch(() => {});
    else setTimeout(startConsumer, 3000);
  }
}

module.exports = { startConsumer };
