const addEvent = (tx, type, payload) =>
  tx.outbox.create({ data: { type, payload } });

module.exports = { addEvent };
