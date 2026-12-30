const test = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const crypto = require("node:crypto");

const { createApp } = require("../dist/app");
const { prisma } = require("../dist/db");
const { verifyStripeSignature } = require("../dist/services/stripe.service");

let server;
let base;
const createdInstitutionIds = [];
const createdUserIds = [];

async function api(path, options = {}) {
  const res = await fetch(base + path, {
    method: options.method || "GET",
    headers: {
      "content-type": "application/json",
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

async function registerTenant(label) {
  const suffix = `${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const { status, data } = await api("/api/auth/register", {
    method: "POST",
    body: {
      email: `${suffix}@test.local`,
      password: "Password1",
      name: label,
      institutionName: `Tenant ${suffix}`,
      slug: suffix,
      schedulingPeriod: "weekly",
    },
  });
  assert.equal(status, 201, JSON.stringify(data));
  createdInstitutionIds.push(data.tenant.institutionId);
  createdUserIds.push(data.user.id);
  return data.token;
}

test.before(async () => {
  server = createServer(createApp());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  base = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const id of createdInstitutionIds) {
    await prisma.institution.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of createdUserIds) {
    await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("health check and unauthenticated access rejected", async () => {
  const health = await api("/api/health");
  assert.equal(health.status, 200);
  const denied = await api("/api/academic/groups");
  assert.equal(denied.status, 401);
});

test("multi-tenant isolation across academic records and cross-tenant audit", async () => {
  const tokenA = await registerTenant("iso-a");
  const tokenB = await registerTenant("iso-b");

  const groupA = await api("/api/academic/groups", {
    method: "POST",
    token: tokenA,
    body: { name: "Alpha Group", capacity: 20 },
  });
  assert.equal(groupA.status, 201);

  const listB = await api("/api/academic/groups", { token: tokenB });
  assert.equal(listB.status, 200);
  assert.equal(listB.data.length, 0);

  const crossRead = await api(`/api/academic/groups/${groupA.data.id}`, {
    token: tokenB,
  });
  assert.equal(crossRead.status, 404);

  const logs = await api("/api/tenants/audit-logs", { token: tokenB });
  assert.equal(logs.status, 200);
  assert.ok(
    logs.data.some((l) => l.action === "CROSS_TENANT_ACCESS_ATTEMPT"),
    "cross-tenant attempt should be audited"
  );

  // Tenant B cannot attach a foreign key owned by tenant A.
  const subjectB = await api("/api/academic/subjects", {
    method: "POST",
    token: tokenB,
    body: { name: "Tenant B Subject" },
  });
  const badUnit = await api("/api/academic/learning-units", {
    method: "POST",
    token: tokenB,
    body: { subjectId: groupA.data.id, learningGroupId: groupA.data.id },
  });
  assert.equal(badUnit.status, 404);
  assert.ok(subjectB.data.id);
});

test("onboarding sample data + solver run + schedule approval/export", async () => {
  const token = await registerTenant("flow");

  const initialStatus = await api("/api/onboarding/status", { token });
  assert.equal(initialStatus.status, 200);
  assert.equal(initialStatus.data.completed, false);

  const sample = await api("/api/onboarding/sample-data", {
    method: "POST",
    token,
    body: { preset: "tutoring" },
  });
  assert.equal(sample.status, 201, JSON.stringify(sample.data));
  assert.ok(sample.data.created.demands > 0);

  const run = await api("/api/scheduling/run", {
    method: "POST",
    token,
    body: {
      window: {
        startDate: "2027-01-04",
        endDate: "2027-01-10",
        daysOfWeek: [1, 2, 3, 4, 5],
        startTime: "08:00",
        endTime: "15:00",
        slotMinutes: 30,
      },
      saveSchedule: true,
      scheduleName: "Weekly Tutoring",
    },
  });
  assert.equal(run.status, 200, JSON.stringify(run.data));
  assert.ok(["OPTIMAL", "FEASIBLE"].includes(run.data.result.status));
  assert.ok(run.data.result.assignments.length > 0);
  assert.ok(run.data.schedule.id);

  const scheduleId = run.data.schedule.id;
  const detail = await api(`/api/schedules/${scheduleId}`, { token });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.sessions.length, run.data.result.assignments.length);

  const calendar = await api(`/api/schedules/${scheduleId}/calendar`, { token });
  assert.equal(calendar.status, 200);
  assert.ok(calendar.data.length > 0);

  const csv = await api(`/api/schedules/${scheduleId}/export?format=csv`, { token });
  assert.equal(csv.status, 200);
  assert.match(csv.data, /session_id,subject,group/);

  const reviewToApproved = await api(`/api/schedules/${scheduleId}`, {
    method: "PUT",
    token,
    body: { status: "APPROVED" },
  });
  assert.equal(reviewToApproved.status, 200, JSON.stringify(reviewToApproved.data));

  const invalid = await api(`/api/schedules/${scheduleId}`, {
    method: "PUT",
    token,
    body: { status: "DRAFT" },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.code, "INVALID_STATUS_TRANSITION");

  const status = await api("/api/onboarding/status", { token });
  assert.equal(status.data.completed, true);
});

test("plan entitlements, quotas and add-on endpoints", async () => {
  const token = await registerTenant("plans");

  const plans = await api("/api/billing/plans", { token });
  assert.equal(plans.status, 200);
  assert.equal(plans.data.plans.length, 3);

  // BASIC cannot enable add-on flags.
  const deniedFlag = await api("/api/tenants/feature-flags", {
    method: "PUT",
    token,
    body: { analyticsDashboard: true },
  });
  assert.equal(deniedFlag.status, 403);

  const deniedAnalytics = await api("/api/addons/analytics/overview", { token });
  assert.equal(deniedAnalytics.status, 403);

  // Upgrade tenant (normally via Stripe webhook) and enable add-on.
  const institutionId = createdInstitutionIds[createdInstitutionIds.length - 1];
  await prisma.institution.update({
    where: { id: institutionId },
    data: { subscriptionPlan: "PROFESSIONAL" },
  });
  const enabledFlag = await api("/api/tenants/feature-flags", {
    method: "PUT",
    token,
    body: { analyticsDashboard: true, instructorPreferences: true },
  });
  assert.equal(enabledFlag.status, 200, JSON.stringify(enabledFlag.data));

  const analytics = await api("/api/addons/analytics/overview", { token });
  assert.equal(analytics.status, 200);
  assert.ok("sessionsByStatus" in analytics.data);

  const instructor = await api("/api/academic/instructors", {
    method: "POST",
    token,
    body: { name: "Pref Instructor" },
  });
  const location = await api("/api/academic/locations", {
    method: "POST",
    token,
    body: { name: "Room P", type: "room", capacity: 20 },
  });
  const prefs = await api(
    `/api/addons/instructors/${instructor.data.id}/preferences`,
    {
      method: "PUT",
      token,
      body: { preferences: [{ locationId: location.data.id, weight: 5 }] },
    }
  );
  assert.equal(prefs.status, 200, JSON.stringify(prefs.data));
  assert.equal(prefs.data.length, 1);

  const usage = await api("/api/billing/monitoring/usage", { token });
  assert.equal(usage.status, 200);
  assert.equal(usage.data.plan, "PROFESSIONAL");
  assert.ok("estimatedSolverCostUsd" in usage.data.usage);

  const checkout = await api("/api/billing/checkout-session", {
    method: "POST",
    token,
    body: { plan: "PROFESSIONAL" },
  });
  // Either Stripe is configured (201/502) or explicitly not configured (503).
  assert.ok([201, 502, 503].includes(checkout.status));
});

test("RLS policies exist for tenant tables", async () => {
  const policies = await prisma.$queryRaw`
    SELECT tablename FROM pg_policies WHERE policyname = 'tenant_isolation'
  `;
  assert.ok(policies.length >= 20, `expected tenant policies, got ${policies.length}`);
});

test("stripe webhook signature verification", () => {
  const secret = "whsec_test";
  const payload = JSON.stringify({ type: "checkout.session.completed" });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${t}.${payload}`)
    .digest("hex");
  assert.equal(verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret), true);
  assert.equal(verifyStripeSignature(payload, `t=${t},v1=deadbeef`, secret), false);
  assert.equal(
    verifyStripeSignature(payload, `t=${t - 999},v1=${sig}`, secret),
    false
  );
});
