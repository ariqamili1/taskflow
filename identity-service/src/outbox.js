// Always pass the transaction client, so the event is saved
// together with the data change, or not at all.
const addEvent = (tx, type, payload) =>
  tx.outbox.create({ data: { type, payload } });

module.exports = { addEvent };
