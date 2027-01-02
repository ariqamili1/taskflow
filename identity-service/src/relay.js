const amqp = require("amqplib");
const prisma = require("./db");

const EXCHANGE = "taskflow.events";
const DEAD_EXCHANGE = "taskflow.dlx";
let channel = null;

async function connect() {
  const connection = await amqp.connect(process.env.RABBITMQ_URL);
  connection.on("error", (err) => console.error("RabbitMQ:", err.message));
  connection.on("close", () => (channel = null));

  // A confirm channel tells us when the broker has stored a message.
  const ch = await connection.createConfirmChannel();
  ch.on("error", (err) => console.error("RabbitMQ channel:", err.message));
  ch.on("close", () => {
    channel = null;
    connection.close().catch(() => {});
  });

  await ch.assertExchange(EXCHANGE, "topic", { durable: true });

  // Messages that keep failing will end up here.
  await ch.assertExchange(DEAD_EXCHANGE, "fanout", { durable: true });
  await ch.assertQueue("taskflow.dead", { durable: true });
  await ch.bindQueue("taskflow.dead", DEAD_EXCHANGE, "");

  await ch.assertQueue("collaboration.events", {
    durable: true,
    deadLetterExchange: DEAD_EXCHANGE,
  });
  await ch.bindQueue("collaboration.events", EXCHANGE, "member.*");

  channel = ch;
}

async function publishPending() {
  const events = await prisma.outbox.findMany({
    where: { publishedAt: null },
    orderBy: { seq: "asc" },
    take: 20,
  });

  for (const event of events) {
    const message = {
      id: event.id,
      type: event.type,
      occurredAt: event.createdAt,
      data: event.payload,
    };
    channel.publish(
      EXCHANGE,
      event.type,
      Buffer.from(JSON.stringify(message)),
      {
        persistent: true,
        messageId: event.id,
        contentType: "application/json",
      },
    );
    await channel.waitForConfirms();

    // Marked only after the confirm. A crash here means the event is sent
    // again, which is why consumers must skip duplicates.
    await prisma.outbox.update({
      where: { seq: event.seq },
      data: { publishedAt: new Date() },
    });
  }
}

async function startRelay() {
  try {
    if (!channel) await connect();
    await publishPending();
  } catch (err) {
    console.error("Outbox relay:", err.message);
  }
  setTimeout(startRelay, 1000);
}

module.exports = { startRelay };
