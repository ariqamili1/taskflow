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

// Membership reaches Collaboration asynchronously, so retry briefly.
async function until(label, fn) {
  let res;
  for (let i = 0; i < 20; i++) {
    res = await fn();
    if (res.status < 300) return res.data;
    await sleep(500);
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
  return { email, token: login.data.token };
}

const check = (label, ok) => console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);

async function main() {
  const a = await newUser("alice");
  const b = await newUser("bob");
  const ws = (
    await call("POST", "/workspaces", a.token, { name: "Tasks test" })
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

  const body = { title: "Write homepage" };
  const first = await call("POST", tasksPath, a.token, body, `create-${stamp}`);
  const again = await call("POST", tasksPath, a.token, body, `create-${stamp}`);
  const list = await call("GET", tasksPath, a.token);
  check(
    "same key creates one task",
    first.data.id === again.data.id && list.data.length === 1,
  );

  const task = first.data;
  const claims = await Promise.all(
    [a, b].map((u, i) =>
      call(
        "POST",
        `/tasks/${task.id}/claim`,
        u.token,
        undefined,
        `claim-${i}-${stamp}`,
      ),
    ),
  );
  const codes = claims
    .map((c) => c.status)
    .sort()
    .join();
  check(`one claim wins (${codes})`, codes === "200,409");

  const version = claims.find((c) => c.status === 200).data.version;
  const edits = await Promise.all([
    call("PATCH", `/tasks/${task.id}`, a.token, {
      version,
      status: "IN_PROGRESS",
    }),
    call("PATCH", `/tasks/${task.id}`, b.token, { version, status: "DONE" }),
  ]);
  const editCodes = edits
    .map((e) => e.status)
    .sort()
    .join();
  check(`one edit wins (${editCodes})`, editCodes === "200,409");
}

main().catch((err) => console.error(err.message));
