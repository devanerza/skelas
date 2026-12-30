const test = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { createApp } = require("../dist/app");
const { prisma } = require("../dist/db");

let server;
let base;
const institutionIds = [];
const userIds = [];

async function api(path, options = {}) {
  const res = await fetch(base + path, {
    method: options.method || "GET",
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  server = createServer(createApp());
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  for (const id of institutionIds) {
    await prisma.institution.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of userIds) {
    await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

const PILOTS = [
  {
    preset: "homeschooling",
    period: "monthly",
    window: {
      startDate: "2027-01-04",
      endDate: "2027-01-31",
      daysOfWeek: [1, 2, 3, 4, 5],
      startTime: "08:00",
      endTime: "16:00",
      slotMinutes: 30,
    },
  },
  {
    preset: "school",
    period: "daily",
    window: {
      startDate: "2027-01-04",
      endDate: "2027-01-08",
      daysOfWeek: [1, 2, 3, 4, 5],
      startTime: "07:00",
      endTime: "17:00",
      slotMinutes: 30,
    },
  },
  {
    preset: "tutoring",
    period: "weekly",
    window: {
      startDate: "2027-01-04",
      endDate: "2027-01-10",
      daysOfWeek: [1, 2, 3, 4, 5],
      startTime: "08:00",
      endTime: "20:00",
      slotMinutes: 30,
    },
  },
];

for (const pilot of PILOTS) {
  test(`pilot ${pilot.preset} schedules generated demands with ${pilot.period} period`, async () => {
    const slug = `pilot-${pilot.preset}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const reg = await api("/api/auth/register", {
      method: "POST",
      body: {
        email: `${slug}@test.local`,
        password: "Password1",
        institutionName: `Pilot ${pilot.preset}`,
        slug,
      },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const token = reg.data.token;
    institutionIds.push(reg.data.tenant.institutionId);
    userIds.push(reg.data.user.id);

    const sample = await api("/api/onboarding/sample-data", {
      method: "POST",
      token,
      body: { preset: pilot.preset },
    });
    assert.equal(sample.status, 201, JSON.stringify(sample.data));

    const tenant = await api("/api/tenants/", { token });
    assert.equal(tenant.data.tenantSettings.schedulingPeriod, pilot.period);

    const demands = await api("/api/planning/demands", { token });
    const expectedSessions = demands.data.reduce(
      (sum, d) => sum + d.sessionsPerPeriod,
      0
    );

    const run = await api("/api/scheduling/run", {
      method: "POST",
      token,
      body: { window: pilot.window, saveSchedule: true, scheduleName: `Pilot ${pilot.preset}` },
    });
    assert.equal(run.status, 200, JSON.stringify(run.data));
    assert.ok(["OPTIMAL", "FEASIBLE"].includes(run.data.result.status));
    assert.equal(run.data.result.assignments.length, expectedSessions);

    const schedules = await api("/api/schedules", { token });
    assert.equal(schedules.data.length, 1);
    assert.equal(schedules.data[0].institutionId, reg.data.tenant.institutionId);
  });
}
