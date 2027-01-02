const BASE = "http://localhost:8080";
const stamp = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, token, body, key) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(key && { "Idempotency-Key": key }),
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

// Retries for up to 60 seconds.
async function until(label, fn, ok = (r) => r.status < 300) {
  let res;
  for (let i = 0; i < 60; i++) {
    res = await fn();
    if (ok(res)) return res.data;
    await sleep(1000);
  }
  throw new Error(
    `Timed out at "${label}": ${res.status} ${JSON.stringify(res.data)}`,
  );
}

async function newUser(name) {
  const email = `${name}-${stamp}@test.com`;
  const password = "Password123";
  await call("POST", "/auth/register", null, { email, password, name });
  const login = await call("POST", "/auth/login", null, { email, password });
  return { email, token: login.data.token, id: login.data.user.id };
}

const check = (label, ok) => console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);

async function main() {
  const a = await newUser("alice");
  const b = await newUser("bob");
  const ws = (
    await call("POST", "/workspaces", a.token, { name: "Notify test" })
  ).data;
  await call("POST", `/workspaces/${ws.id}/invitations`, a.token, {
    email: b.email,
  });
  const inv = (await call("GET", "/invitations", b.token)).data[0];
  await call("POST", `/invitations/${inv.id}/accept`, b.token);

  const project = await until("create project", () =>
    call("POST", "/projects", a.token, { workspaceId: ws.id, name: "Website" }),
  );
  const tasksPath = `/projects/${project.id}/tasks`;
  await until("bob sees project", () => call("GET", tasksPath, b.token));

  const created = await call(
    "POST",
    tasksPath,
    a.token,
    { title: "Write homepage", assigneeId: b.id },
    `notify-${stamp}`,
  );

  const inbox = () => call("GET", "/notifications", b.token);
  const count = (n) => (r) => r.status === 200 && r.data.items.length === n;

  console.log("Waiting for notifications...");
  await until("assignment notification", inbox, count(1));
  check("assignment notification arrived", true);

  await call("PATCH", `/tasks/${created.data.id}`, a.token, {
    version: 1,
    status: "DONE",
  });
  const two = await until("status notification", inbox, count(2));
  check("status notification arrived", two.unread === 2);

  await call("POST", "/notifications/read-all", b.token);
  check("unread is 0 after read-all", (await inbox()).data.unread === 0);
}

main().catch((err) => console.error(err.message));
