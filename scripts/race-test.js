// 1 free seat, 4 users accept at the same time. Expected: one 201, three 409.
const BASE = "http://localhost:8080";
const ROUNDS = 5;

async function call(method, path, token, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

// Same as call(), but stops the script if the setup request fails.
async function must(...args) {
  const res = await call(...args);
  if (res.status >= 300) {
    throw new Error(
      `${args[0]} ${args[1]} -> ${res.status} ${JSON.stringify(res.data)}`,
    );
  }
  return res.data;
}

async function newUser(email) {
  const password = "Password123";
  await must("POST", "/auth/register", null, {
    email,
    password,
    name: "Racer",
  });
  const login = await must("POST", "/auth/login", null, { email, password });
  return login.token;
}

async function invitedUser(email, owner, workspaceId) {
  const token = await newUser(email);
  await must("POST", `/workspaces/${workspaceId}/invitations`, owner, {
    email,
  });
  const invitations = await must("GET", "/invitations", token);
  return { token, invitationId: invitations[0].id };
}

const accept = (u) =>
  call("POST", `/invitations/${u.invitationId}/accept`, u.token);

async function round(n) {
  const stamp = `${Date.now()}-${n}`;
  const owner = await newUser(`owner-${stamp}@race.test`);
  const ws = await must("POST", "/workspaces", owner, { name: "Race test" });

  // Owner + 3 members = 4 of 5 seats used
  for (let i = 0; i < 3; i++) {
    const u = await invitedUser(`filler${i}-${stamp}@race.test`, owner, ws.id);
    const res = await accept(u);
    if (res.status !== 201)
      throw new Error(`Setup accept failed: ${res.status}`);
  }

  const racers = [];
  for (let i = 0; i < 4; i++) {
    racers.push(
      await invitedUser(`racer${i}-${stamp}@race.test`, owner, ws.id),
    );
  }

  const results = (await Promise.all(racers.map(accept))).map((r) => r.status);
  const members = await must("GET", `/workspaces/${ws.id}/members`, owner);

  const pass =
    members.used === 5 &&
    results.filter((s) => s === 201).length === 1 &&
    results.filter((s) => s === 409).length === 3;

  console.log(
    `Round ${n}: [${results.join(", ")}] seats ${members.used}/${members.seatLimit} ${pass ? "PASS" : "FAIL"}`,
  );
  return pass;
}

async function main() {
  let passed = 0;
  for (let n = 1; n <= ROUNDS; n++) {
    if (await round(n)) passed++;
  }
  console.log(`${passed}/${ROUNDS} rounds passed`);
  process.exit(passed === ROUNDS ? 0 : 1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
