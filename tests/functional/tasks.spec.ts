// @vitest-environment node
/**
 * SKILL LINK — functional tests: tasks.
 *
 * Posting work, the 3 km feed, applying, and the poster's decision. The whole
 * marketplace hangs off these routes, so the rules that matter most here are
 * the ones about who is allowed to do what to whose task.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import {
  resetDb, storeApi, realtimeStub, makeUser, makeTask, sessionFor, bearer, mount,
  IN_RADIUS, NEARBY, FAR_AWAY,
} from "../helpers/harness";

const h = vi.hoisted(() => {
  const db: any = {
    users: [], otps: [], tasks: [], applications: [], conversations: [], messages: [],
    reports: [], transactions: [], teams: [], reviews: [], notifications: [], meta: {},
  };
  return { db };
});

vi.mock("../../backend/src/store.js", () => storeApi(h.db));
vi.mock("../../backend/src/realtime.js", () => realtimeStub());

const { default: taskRoutes } = await import("../../backend/src/routes/tasks.js");
const { attachUser } = await import("../../backend/src/auth.js");

const app = () => mount(attachUser, { "/tasks": taskRoutes });

const validTask = {
  title: "Fix the kitchen tap",
  description: "The tap in the kitchen drips all night and needs a new washer.",
  tag: "Manual",
  budget: 500,
  dueDate: new Date(Date.now() + 7 * 86400000).toISOString(),
  location: IN_RADIUS,
};

/** A poster, an acceptor, and tokens for both. */
function cast() {
  const poster = makeUser({ username: "poster", role: "poster" });
  const acceptor = makeUser({ username: "acceptor", role: "acceptor" });
  h.db.users.push(poster, acceptor);
  return {
    poster,
    acceptor,
    posterToken: sessionFor(poster),
    acceptorToken: sessionFor(acceptor),
  };
}

beforeEach(() => resetDb(h.db));

/* ------------------------------------------------------------------ */
/* Posting                                                             */
/* ------------------------------------------------------------------ */

describe("POST /tasks", () => {
  it("creates a task", async () => {
    const { posterToken } = cast();
    const res = await request(app()).post("/tasks").set(bearer(posterToken)).send(validTask);
    expect(res.status).toBe(201);
  });

  it("stores it in the database", async () => {
    const { posterToken } = cast();
    await request(app()).post("/tasks").set(bearer(posterToken)).send(validTask);
    expect(h.db.tasks).toHaveLength(1);
  });

  it("files it under the person who posted it", async () => {
    const { poster, posterToken } = cast();
    await request(app()).post("/tasks").set(bearer(posterToken)).send(validTask);
    expect(h.db.tasks[0].posterId).toBe(poster.id);
  });

  it("opens the task for applications", async () => {
    const { posterToken } = cast();
    const res = await request(app()).post("/tasks").set(bearer(posterToken)).send(validTask);
    expect(res.body.task.status).toBe("open");
  });

  it("starts with nobody assigned", async () => {
    const { posterToken } = cast();
    const res = await request(app()).post("/tasks").set(bearer(posterToken)).send(validTask);
    expect(res.body.task.acceptorId ?? null).toBeNull();
  });

  it("prices it in rupees", async () => {
    const { posterToken } = cast();
    await request(app()).post("/tasks").set(bearer(posterToken)).send(validTask);
    expect(h.db.tasks[0].currency).toBe("INR");
  });

  it("falls back to the poster's own location", async () => {
    const { posterToken } = cast();
    const { location: _drop, ...noLocation } = validTask;
    const res = await request(app()).post("/tasks").set(bearer(posterToken)).send(noLocation);
    expect(res.status).toBe(201);
  });

  it("refuses an unauthenticated post", async () => {
    const res = await request(app()).post("/tasks").send(validTask);
    expect(res.status).toBe(401);
  });

  it("refuses a banned poster", async () => {
    const banned = makeUser({ banned: true, banReason: "Spam" });
    h.db.users.push(banned);
    const res = await request(app()).post("/tasks").set(bearer(sessionFor(banned))).send(validTask);
    expect(res.status).toBe(403);
  });

  const invalid: [string, Record<string, unknown>, string][] = [
    ["a title under 5 characters", { title: "Tap" }, "Give the task a title of at least 5 characters."],
    ["an empty title", { title: "" }, "Give the task a title of at least 5 characters."],
    ["a title of spaces", { title: "        " }, "Give the task a title of at least 5 characters."],
    ["a missing title", { title: undefined }, "Give the task a title of at least 5 characters."],
    ["a description under 15 characters", { description: "Too short" }, "Describe the task in a little more detail."],
    ["an empty description", { description: "" }, "Describe the task in a little more detail."],
    ["a missing description", { description: undefined }, "Describe the task in a little more detail."],
    ["an unknown tag", { tag: "Nonsense" }, "Pick a valid tag."],
    ["a missing tag", { tag: undefined }, "Pick a valid tag."],
    ["a lowercase tag", { tag: "manual" }, "Pick a valid tag."],
    ["a zero budget", { budget: 0 }, "Enter a budget."],
    ["a negative budget", { budget: -100 }, "Enter a budget."],
    ["a non-numeric budget", { budget: "free" }, "Enter a budget."],
    ["a missing budget", { budget: undefined }, "Enter a budget."],
    ["a missing due date", { dueDate: undefined }, "Pick a due date."],
    ["an empty due date", { dueDate: "" }, "Pick a due date."],
  ];

  it.each(invalid)("rejects %s", async (_label, patch, message) => {
    const { posterToken } = cast();
    const res = await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(message);
  });

  it.each(invalid)("stores nothing when it rejects %s", async (_label, patch) => {
    const { posterToken } = cast();
    await request(app()).post("/tasks").set(bearer(posterToken)).send({ ...validTask, ...patch });
    expect(h.db.tasks).toHaveLength(0);
  });

  it.each(["Technical", "Creative", "Manual", "Tutoring", "Consultation", "Delivery", "Household", "Other"])(
    "accepts the tag %s",
    async (tag) => {
      const { posterToken } = cast();
      const res = await request(app())
        .post("/tasks").set(bearer(posterToken)).send({ ...validTask, tag });
      expect(res.status).toBe(201);
    },
  );

  it.each(["online", "in_person", "hybrid"])("accepts the work mode %s", async (workMode) => {
    const { posterToken } = cast();
    const res = await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, workMode });
    expect(res.body.task.workMode).toBe(workMode);
  });

  it("falls back to in_person for an unknown work mode", async () => {
    const { posterToken } = cast();
    const res = await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, workMode: "telepathy" });
    expect(res.body.task.workMode).toBe("in_person");
  });

  it.each(["flexible", "soon", "urgent"])("accepts the urgency %s", async (urgency) => {
    const { posterToken } = cast();
    const res = await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, urgency });
    expect(res.body.task.urgency).toBe(urgency);
  });

  it("falls back to flexible for an unknown urgency", async () => {
    const { posterToken } = cast();
    const res = await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, urgency: "yesterday" });
    expect(res.body.task.urgency).toBe("flexible");
  });

  it("caps the skills list at twelve", async () => {
    const { posterToken } = cast();
    const skills = Array.from({ length: 40 }, (_, i) => `skill${i}`);
    await request(app()).post("/tasks").set(bearer(posterToken)).send({ ...validTask, skills });
    expect(h.db.tasks[0].skills).toHaveLength(12);
  });

  it("ignores a non-array skills value", async () => {
    const { posterToken } = cast();
    await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, skills: "plumbing" });
    expect(h.db.tasks[0].skills).toEqual([]);
  });

  it("trims the title", async () => {
    const { posterToken } = cast();
    await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, title: "  Fix the tap  " });
    expect(h.db.tasks[0].title).toBe("Fix the tap");
  });

  it("ignores a posterId smuggled in the body", async () => {
    const { poster, posterToken } = cast();
    await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, posterId: "usr_someone_else" });
    expect(h.db.tasks[0].posterId).toBe(poster.id);
  });

  it("ignores an acceptorId smuggled in the body", async () => {
    const { posterToken } = cast();
    await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, acceptorId: "usr_hijack" });
    expect(h.db.tasks[0].acceptorId).toBeNull();
  });

  it("ignores a status smuggled in the body", async () => {
    const { posterToken } = cast();
    await request(app())
      .post("/tasks").set(bearer(posterToken)).send({ ...validTask, status: "paid" });
    expect(h.db.tasks[0].status).toBe("open");
  });
});

/* ------------------------------------------------------------------ */
/* The 3 km feed                                                       */
/* ------------------------------------------------------------------ */

describe("GET /tasks/feed", () => {
  it("asks for a location before showing anything", async () => {
    const user = makeUser({ location: null });
    h.db.users.push(user);
    const res = await request(app()).get("/tasks/feed").set(bearer(sessionFor(user)));
    expect(res.body.needsLocation).toBe(true);
  });

  it("returns no tasks while the location is missing", async () => {
    const user = makeUser({ location: null });
    h.db.users.push(user);
    const res = await request(app()).get("/tasks/feed").set(bearer(sessionFor(user)));
    expect(res.body.tasks).toEqual([]);
  });

  it("shows a nearby open task", async () => {
    const { poster, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: NEARBY }));
    const res = await request(app()).get("/tasks/feed").set(bearer(acceptorToken));
    expect(res.body.tasks).toHaveLength(1);
  });

  it("hides a task further than 3 km away", async () => {
    const { poster, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: FAR_AWAY }));
    const res = await request(app()).get("/tasks/feed").set(bearer(acceptorToken));
    expect(res.body.tasks).toEqual([]);
  });

  it("reports how far the nearest one is when the feed is empty", async () => {
    const { poster, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: FAR_AWAY }));
    const res = await request(app()).get("/tasks/feed").set(bearer(acceptorToken));
    expect(res.body.nearestKm).toBeGreaterThan(3);
  });

  it("never shows you your own task", async () => {
    const { poster, posterToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: NEARBY }));
    const res = await request(app()).get("/tasks/feed").set(bearer(posterToken));
    expect(res.body.tasks).toEqual([]);
  });

  it("counts your own open tasks when the feed is empty", async () => {
    const { poster, posterToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: NEARBY }));
    const res = await request(app()).get("/tasks/feed").set(bearer(posterToken));
    expect(res.body.ownOpenCount).toBe(1);
  });

  it.each(["assigned", "completed", "paid", "cancelled"])(
    "hides a task whose status is %s",
    async (status) => {
      const { poster, acceptorToken } = cast();
      h.db.tasks.push(makeTask({ posterId: poster.id, location: NEARBY, status }));
      const res = await request(app()).get("/tasks/feed").set(bearer(acceptorToken));
      expect(res.body.tasks).toEqual([]);
    },
  );

  it("hides a deleted task", async () => {
    const { poster, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: NEARBY, deletedAt: new Date().toISOString() }));
    const res = await request(app()).get("/tasks/feed").set(bearer(acceptorToken));
    expect(res.body.tasks).toEqual([]);
  });

  it("narrows to a smaller radius when asked", async () => {
    const { poster, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, location: NEARBY }));
    const res = await request(app()).get("/tasks/feed?radius=0.5").set(bearer(acceptorToken));
    expect(res.body.radius).toBe(0.5);
  });

  it("never widens past the 3 km rule", async () => {
    const { acceptorToken } = cast();
    const res = await request(app()).get("/tasks/feed?radius=500").set(bearer(acceptorToken));
    expect(res.body.radius).toBeLessThanOrEqual(3);
  });

  it("refuses an unauthenticated read", async () => {
    const res = await request(app()).get("/tasks/feed");
    expect(res.status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
/* The personal lists                                                  */
/* ------------------------------------------------------------------ */

describe("the personal task lists", () => {
  it("GET /tasks/mine returns what you posted", async () => {
    const { poster, posterToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id }));
    const res = await request(app()).get("/tasks/mine").set(bearer(posterToken));
    expect(res.body.tasks).toHaveLength(1);
  });

  it("GET /tasks/mine excludes other people's tasks", async () => {
    const { poster, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id }));
    const res = await request(app()).get("/tasks/mine").set(bearer(acceptorToken));
    expect(res.body.tasks).toEqual([]);
  });

  it("GET /tasks/mine excludes deleted tasks", async () => {
    const { poster, posterToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, deletedAt: new Date().toISOString() }));
    const res = await request(app()).get("/tasks/mine").set(bearer(posterToken));
    expect(res.body.tasks).toEqual([]);
  });

  it("GET /tasks/assigned returns work you took on", async () => {
    const { poster, acceptor, acceptorToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, acceptorId: acceptor.id, status: "assigned" }));
    const res = await request(app()).get("/tasks/assigned").set(bearer(acceptorToken));
    expect(res.body.tasks).toHaveLength(1);
  });

  it("GET /tasks/assigned is empty for the poster", async () => {
    const { poster, acceptor, posterToken } = cast();
    h.db.tasks.push(makeTask({ posterId: poster.id, acceptorId: acceptor.id, status: "assigned" }));
    const res = await request(app()).get("/tasks/assigned").set(bearer(posterToken));
    expect(res.body.tasks).toEqual([]);
  });

  it("GET /tasks/applied returns tasks you applied to", async () => {
    const { poster, acceptor, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    h.db.applications.push({ id: "app_1", taskId: task.id, userId: acceptor.id, status: "pending" });
    const res = await request(app()).get("/tasks/applied").set(bearer(acceptorToken));
    expect(res.body.tasks).toHaveLength(1);
  });

  it("GET /tasks/applied is empty when you applied to nothing", async () => {
    const { acceptorToken } = cast();
    const res = await request(app()).get("/tasks/applied").set(bearer(acceptorToken));
    expect(res.body.tasks).toEqual([]);
  });

  it.each(["/tasks/mine", "/tasks/assigned", "/tasks/applied"])(
    "%s refuses an unauthenticated read",
    async (path) => {
      const res = await request(app()).get(path);
      expect(res.status).toBe(401);
    },
  );
});

/* ------------------------------------------------------------------ */
/* Reading one task                                                    */
/* ------------------------------------------------------------------ */

describe("GET /tasks/:id", () => {
  it("returns the task", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app()).get(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(res.status).toBe(200);
    expect(res.body.task.id).toBe(task.id);
  });

  it("404s on a task that does not exist", async () => {
    const { posterToken } = cast();
    const res = await request(app()).get("/tasks/tsk_nope").set(bearer(posterToken));
    expect(res.status).toBe(404);
  });

  it("404s on a deleted task", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id, deletedAt: new Date().toISOString() });
    h.db.tasks.push(task);
    const res = await request(app()).get(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(res.status).toBe(404);
  });

  it("counts a view from someone else", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app()).get(`/tasks/${task.id}`).set(bearer(acceptorToken));
    expect(task.views).toBe(1);
  });

  it("does not count the poster's own visit", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app()).get(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(task.views).toBe(0);
  });

  it("counts one viewer once, however often they look", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app()).get(`/tasks/${task.id}`).set(bearer(acceptorToken));
    await request(app()).get(`/tasks/${task.id}`).set(bearer(acceptorToken));
    await request(app()).get(`/tasks/${task.id}`).set(bearer(acceptorToken));
    expect(task.views).toBe(1);
  });

  it("refuses an unauthenticated read", async () => {
    const { poster } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app()).get(`/tasks/${task.id}`);
    expect(res.status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
/* Editing and deleting                                                */
/* ------------------------------------------------------------------ */

describe("PATCH /tasks/:id", () => {
  it("lets the poster change the title", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(posterToken)).send({ title: "A better title" });
    expect(res.status).toBe(200);
    expect(task.title).toBe("A better title");
  });

  it.each(["description", "tag", "budget", "dueDate", "workMode", "urgency"])(
    "lets the poster change %s",
    async (field) => {
      const { poster, posterToken } = cast();
      const task = makeTask({ posterId: poster.id });
      h.db.tasks.push(task);
      const res = await request(app())
        .patch(`/tasks/${task.id}`).set(bearer(posterToken)).send({ [field]: "changed" });
      expect(res.status).toBe(200);
      expect(task[field]).toBe("changed");
    },
  );

  it("refuses an edit from somebody else", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(acceptorToken)).send({ title: "Hijacked" });
    expect(res.status).toBe(403);
  });

  it("leaves the task untouched when it refuses", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, title: "Original" });
    h.db.tasks.push(task);
    await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(acceptorToken)).send({ title: "Hijacked" });
    expect(task.title).toBe("Original");
  });

  it("ignores a posterId in the patch body", async () => {
    const { poster, acceptor, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(posterToken)).send({ posterId: acceptor.id });
    expect(task.posterId).toBe(poster.id);
  });

  it("ignores an acceptorId in the patch body", async () => {
    const { poster, acceptor, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(posterToken)).send({ acceptorId: acceptor.id });
    expect(task.acceptorId).toBeNull();
  });

  it("ignores an escrow balance in the patch body", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(posterToken)).send({ escrow: { funded: 999999, released: 0 } });
    expect(task.escrow.funded).toBe(0);
  });

  it.each(["completed", "paid"])("refuses to edit a task that is %s", async (status) => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id, status });
    h.db.tasks.push(task);
    const res = await request(app())
      .patch(`/tasks/${task.id}`).set(bearer(posterToken)).send({ title: "Too late" });
    expect(res.status).toBe(400);
  });

  it("404s on a task that does not exist", async () => {
    const { posterToken } = cast();
    const res = await request(app())
      .patch("/tasks/tsk_nope").set(bearer(posterToken)).send({ title: "Ghost" });
    expect(res.status).toBe(404);
  });

  it("refuses an unauthenticated edit", async () => {
    const { poster } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app()).patch(`/tasks/${task.id}`).send({ title: "Anon" });
    expect(res.status).toBe(401);
  });
});

describe("DELETE /tasks/:id", () => {
  it("lets the poster delete an open task", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app()).delete(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(res.status).toBe(200);
  });

  it("marks it deleted rather than dropping the row", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    await request(app()).delete(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(task.deletedAt).toEqual(expect.any(String));
    expect(h.db.tasks).toHaveLength(1);
  });

  it("refuses a delete from somebody else", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app()).delete(`/tasks/${task.id}`).set(bearer(acceptorToken));
    expect(res.status).toBe(403);
  });

  it("refuses while somebody is working on it", async () => {
    const { poster, acceptor, posterToken } = cast();
    const task = makeTask({ posterId: poster.id, acceptorId: acceptor.id, status: "assigned" });
    h.db.tasks.push(task);
    const res = await request(app()).delete(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(res.status).toBe(400);
  });

  it("allows it once the assignment is cancelled", async () => {
    const { poster, acceptor, posterToken } = cast();
    const task = makeTask({ posterId: poster.id, acceptorId: acceptor.id, status: "cancelled" });
    h.db.tasks.push(task);
    const res = await request(app()).delete(`/tasks/${task.id}`).set(bearer(posterToken));
    expect(res.status).toBe(200);
  });

  it("404s on a task that does not exist", async () => {
    const { posterToken } = cast();
    const res = await request(app()).delete("/tasks/tsk_nope").set(bearer(posterToken));
    expect(res.status).toBe(404);
  });

  it("refuses an unauthenticated delete", async () => {
    const { poster } = cast();
    const task = makeTask({ posterId: poster.id });
    h.db.tasks.push(task);
    const res = await request(app()).delete(`/tasks/${task.id}`);
    expect(res.status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
/* Applying                                                            */
/* ------------------------------------------------------------------ */

describe("POST /tasks/:id/apply", () => {
  it("records the application", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app())
      .post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({ message: "I can do this." });
    expect(res.status).toBe(201);
    expect(h.db.applications).toHaveLength(1);
  });

  it("starts the application pending", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({});
    expect(res.body.application.status).toBe("pending");
  });

  it("keeps the applicant's message", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app())
      .post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({ message: "Free on Tuesday." });
    expect(res.body.application.message).toBe("Free on Tuesday.");
  });

  it("caps the message at 600 characters", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app())
      .post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({ message: "x".repeat(5000) });
    expect(res.body.application.message.length).toBe(600);
  });

  it("notifies the poster", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({});
    expect(h.db.notifications.some((n: any) => n.userId === poster.id)).toBe(true);
  });

  it("refuses a second application to the same task", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({});
    const res = await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({});
    expect(res.status).toBe(409);
  });

  it("refuses the poster applying to their own task", async () => {
    const { poster, posterToken } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(400);
  });

  it.each(["assigned", "completed", "paid", "cancelled"])(
    "refuses to apply to a task that is %s",
    async (status) => {
      const { poster, acceptorToken } = cast();
      const task = makeTask({ posterId: poster.id, location: NEARBY, status });
      h.db.tasks.push(task);
      const res = await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({});
      expect(res.status).toBe(400);
    },
  );

  it("refuses a task outside the 3 km area", async () => {
    const { poster, acceptorToken } = cast();
    const task = makeTask({ posterId: poster.id, location: FAR_AWAY });
    h.db.tasks.push(task);
    const res = await request(app()).post(`/tasks/${task.id}/apply`).set(bearer(acceptorToken)).send({});
    expect(res.status).toBe(403);
  });

  it("refuses an acceptor who is not yet approved", async () => {
    const poster = makeUser({ username: "poster" });
    const pending = makeUser({
      username: "pending",
      role: "acceptor",
      verification: { status: "details_required", licences: [] },
    });
    h.db.users.push(poster, pending);
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app())
      .post(`/tasks/${task.id}/apply`).set(bearer(sessionFor(pending))).send({});
    expect(res.status).toBe(403);
    expect(res.body.needsApproval).toBe(true);
  });

  it("refuses a poster-only account", async () => {
    const poster = makeUser({ username: "poster" });
    const posterOnly = makeUser({
      username: "posteronly",
      role: "poster",
      verification: { status: "not_required", licences: [] },
    });
    h.db.users.push(poster, posterOnly);
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app())
      .post(`/tasks/${task.id}/apply`).set(bearer(sessionFor(posterOnly))).send({});
    expect(res.status).toBe(403);
  });

  it("404s on a task that does not exist", async () => {
    const { acceptorToken } = cast();
    const res = await request(app()).post("/tasks/tsk_nope/apply").set(bearer(acceptorToken)).send({});
    expect(res.status).toBe(404);
  });

  it("refuses an unauthenticated application", async () => {
    const { poster } = cast();
    const task = makeTask({ posterId: poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const res = await request(app()).post(`/tasks/${task.id}/apply`).send({});
    expect(res.status).toBe(401);
  });
});

/* ------------------------------------------------------------------ */
/* The poster's decision                                               */
/* ------------------------------------------------------------------ */

describe("POST /tasks/:id/applications/:appId/:decision", () => {
  /** An open task with one pending application on it. */
  function withApplication() {
    const c = cast();
    const task = makeTask({ posterId: c.poster.id, location: NEARBY });
    h.db.tasks.push(task);
    const application = {
      id: "app_1",
      taskId: task.id,
      userId: c.acceptor.id,
      message: "I can do this.",
      quote: null,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    h.db.applications.push(application);
    return { ...c, task, application };
  }

  it("accepts an applicant", async () => {
    const { task, application, posterToken } = withApplication();
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(200);
  });

  it("puts the acceptor on the task", async () => {
    const { task, application, acceptor, posterToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    expect(task.acceptorId).toBe(acceptor.id);
  });

  it("moves the task to assigned", async () => {
    const { task, application, posterToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    expect(task.status).toBe("assigned");
  });

  it("opens a conversation for the two of them", async () => {
    const { task, application, posterToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    expect(h.db.conversations).toHaveLength(1);
    expect(task.conversationId).toBe(h.db.conversations[0].id);
  });

  it("closes everybody else's application", async () => {
    const { task, application, posterToken } = withApplication();
    const other = makeUser({ username: "other" });
    h.db.users.push(other);
    const otherApp = {
      id: "app_2", taskId: task.id, userId: other.id, status: "pending", createdAt: new Date().toISOString(),
    };
    h.db.applications.push(otherApp);
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    expect(otherApp.status).toBe("closed");
  });

  it("declines an applicant", async () => {
    const { task, application, posterToken } = withApplication();
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/decline`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(200);
    expect(application.status).toBe("declined");
  });

  it("leaves the task open after a decline", async () => {
    const { task, application, posterToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/decline`).set(bearer(posterToken)).send({});
    expect(task.status).toBe("open");
    expect(task.acceptorId).toBeNull();
  });

  it("notifies the applicant of a decline", async () => {
    const { task, application, acceptor, posterToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/decline`).set(bearer(posterToken)).send({});
    expect(h.db.notifications.some((n: any) => n.userId === acceptor.id)).toBe(true);
  });

  it("refuses a decision from anyone but the poster", async () => {
    const { task, application, acceptorToken } = withApplication();
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(acceptorToken)).send({});
    expect(res.status).toBe(403);
  });

  it("does not assign the task when it refuses", async () => {
    const { task, application, acceptorToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(acceptorToken)).send({});
    expect(task.acceptorId).toBeNull();
  });

  it("refuses a second acceptance once somebody is on it", async () => {
    const { task, application, posterToken } = withApplication();
    await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    const other = makeUser({ username: "other" });
    h.db.users.push(other);
    h.db.applications.push({
      id: "app_2", taskId: task.id, userId: other.id, status: "pending", createdAt: new Date().toISOString(),
    });
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/app_2/accept`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(400);
  });

  it.each(["approve", "reject", "delete", "ACCEPT"])("rejects the unknown decision %s", async (decision) => {
    const { task, application, posterToken } = withApplication();
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/${decision}`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(400);
  });

  it("404s on an application that does not exist", async () => {
    const { task, posterToken } = withApplication();
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/app_nope/accept`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(404);
  });

  it("404s when the application belongs to another task", async () => {
    const { application, posterToken, poster } = withApplication();
    const otherTask = makeTask({ posterId: poster.id });
    h.db.tasks.push(otherTask);
    const res = await request(app())
      .post(`/tasks/${otherTask.id}/applications/${application.id}/accept`).set(bearer(posterToken)).send({});
    expect(res.status).toBe(404);
  });

  it("refuses an unauthenticated decision", async () => {
    const { task, application } = withApplication();
    const res = await request(app())
      .post(`/tasks/${task.id}/applications/${application.id}/accept`).send({});
    expect(res.status).toBe(401);
  });
});
