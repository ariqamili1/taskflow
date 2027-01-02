const amqp = require("amqplib");
const { z } = require("zod");
const prisma = require("./db");
const { lockWorkspace } = require("./access");

const EXCHANGE = "taskflow.events";
const DEAD_EXCHANGE = "taskflow.dlx";
const QUEUE = "collaboration.events";

const ids = { workspaceId: z.string().uuid(), userId: z.string().uuid() };

const eventSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().uuid(),
    type: z.literal("member.joined"),
    data: z.object({ ...ids, role: z.enum(["OWNER", "ADMIN", "MEMBER"]) }),
  }),
  z.object({
    id: z.string().uuid(),
    type: z.literal("member.removed"),
    data: z.object(ids),
  }),
]);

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

    const { workspaceId, userId, role } = event.data;
    await lockWorkspace(tx, workspaceId);

    if (event.type === "member.joined") {
      await tx.membership.upsert({
        where: { workspaceId_userId: { workspaceId, userId } },
        create: { workspaceId, userId, role },
        update: { role },
      });
      const open = await tx.project.findMany({
        where: { workspaceId, isOpen: true },
      });
      await tx.projectMember.createMany({
        data: open.map((p) => ({ projectId: p.id, userId })),
        skipDuplicates: true,
      });
    } else {
      await tx.membership.deleteMany({ where: { workspaceId, userId } });
      await tx.projectMember.deleteMany({
        where: { userId, project: { workspaceId } },
      });
      await tx.task.updateMany({
        where: { assigneeId: userId, project: { workspaceId } },
        data: { assigneeId: null, version: { increment: 1 } },
      });
    }
    console.log(`Applied ${event.type} for user ${userId}`);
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
    await channel.bindQueue(QUEUE, EXCHANGE, "member.*");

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
