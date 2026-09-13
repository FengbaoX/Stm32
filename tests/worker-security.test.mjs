import assert from "node:assert/strict";
import { onAdminRequest } from "../functions/api/admin.js";
import { onRequestPost as submitApplication } from "../functions/api/submit.js";

const env = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  EMAIL_OTP_ENABLED: "true",
  RECRUITMENT_CYCLE: "2026-autumn",
};

const admin = { email: "admin@example.com", display_name: "管理员", role: "admin", active: true };
const interviewer = { email: "interviewer@example.com", display_name: "面试官", role: "interviewer", active: true };
const fullInterviewer = { email: "full@example.com", display_name: "全职面试官", role: "full_interviewer", active: true };
const staff = [admin, interviewer, fullInterviewer];

function application(id, name, email, track = "embedded") {
  return {
    id,
    cycle: "2026-autumn",
    name,
    phone: "13800138000",
    email,
    grade: "大一",
    track,
    second_track: null,
    accept_adjustment: true,
    hours: "6-10",
    status: "已提交",
    message: "报名陈述",
    source: "",
    privacy_consent_version: "2026-09-13-v2",
    privacy_consent_at: "2026-09-13T01:00:00Z",
    cross_border_consent_version: "2026-09-13-v1",
    cross_border_consent_at: "2026-09-13T01:00:00Z",
    created_at: "2026-09-13T01:00:00Z",
    updated_at: "2026-09-13T01:00:00Z",
    edit_count: 0,
  };
}

const first = application("11111111-1111-4111-8111-111111111111", "甲同学", "a@example.com");
const second = application("22222222-2222-4222-8222-222222222222", "乙同学", "b@example.com", "vision");
const assignment = {
  id: "33333333-3333-4333-8333-333333333333",
  application_id: first.id,
  interviewer_email: interviewer.email,
  assigned_by: admin.email,
  created_at: "2026-09-13T01:00:00Z",
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

let exportAuditCount = 0;
const authByToken = new Map([
  ["admin-token", admin],
  ["interviewer-token", interviewer],
  ["full-token", fullInterviewer],
]);

globalThis.fetch = async (url, options = {}) => {
  const parsed = new URL(url);
  const table = parsed.pathname.split("/rest/v1/")[1];
  const method = options.method || "GET";

  if (parsed.pathname.endsWith("/auth/v1/user")) {
    const token = String(options.headers?.Authorization || "").replace(/^Bearer\s+/, "");
    const profile = authByToken.get(token);
    return profile ? jsonResponse({ email: profile.email }) : jsonResponse({ error: "invalid_token" }, 401);
  }

  if (table === "staff_profiles") {
    const emailFilter = parsed.searchParams.get("email");
    if (emailFilter?.startsWith("eq.")) {
      const email = emailFilter.slice(3);
      return jsonResponse(staff.filter((member) => member.email === email && member.active));
    }
    return jsonResponse(staff);
  }

  if (table === "applications" && method === "GET") return jsonResponse([first, second]);
  if (table === "interview_assignments" && method === "GET") {
    const emailFilter = parsed.searchParams.get("interviewer_email");
    const applicationFilter = parsed.searchParams.get("application_id");
    if (emailFilter?.startsWith("eq.") || applicationFilter?.startsWith("eq.")) {
      const email = emailFilter?.startsWith("eq.") ? emailFilter.slice(3) : null;
      const applicationId = applicationFilter?.startsWith("eq.") ? applicationFilter.slice(3) : null;
      const matches = email === interviewer.email && applicationId === first.id;
      return jsonResponse(matches ? [assignment] : []);
    }
    return jsonResponse([assignment]);
  }
  if (table === "interview_reviews" && method === "GET") return jsonResponse([]);
  if (table === "interview_reviews" && method === "POST") {
    return jsonResponse([JSON.parse(options.body)]);
  }
  if (table === "admin_audit_logs" && method === "POST") {
    exportAuditCount += 1;
    return new Response(null, { status: 201 });
  }
  throw new Error(`Unhandled mock request: ${method} ${url}`);
};

function adminRequest(path, { token, method = "GET", body } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`https://site.test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Anonymous users cannot access the admin API.
let response = await onAdminRequest({ request: adminRequest("/api/admin/data"), env });
assert.equal(response.status, 401);

// A normal interviewer only sees assigned applications.
response = await onAdminRequest({ request: adminRequest("/api/admin/data?cycle=2026-autumn", { token: "interviewer-token" }), env });
assert.equal(response.status, 200);
let data = await response.json();
assert.deepEqual(data.applications.map((item) => item.id), [first.id]);
assert.equal(data.applications[0].email, "a**@example.com");

// A normal interviewer cannot review an unassigned application.
response = await onAdminRequest({
  request: adminRequest("/api/admin/review", {
    token: "interviewer-token",
    method: "POST",
    body: {
      applicationId: second.id,
      action: "submit",
      score_technical: 5,
      score_project: 5,
      score_problem_solving: 5,
      score_communication: 5,
      score_motivation: 5,
      score_overall: 5,
      recommendation: "strong_yes",
      notes: "不应成功",
    },
  }),
  env,
});
assert.equal(response.status, 403);

// A full interviewer sees all applications and can review an unassigned one.
response = await onAdminRequest({ request: adminRequest("/api/admin/data?cycle=2026-autumn", { token: "full-token" }), env });
data = await response.json();
assert.equal(data.applications.length, 2);
response = await onAdminRequest({
  request: adminRequest("/api/admin/review", {
    token: "full-token",
    method: "POST",
    body: {
      applicationId: second.id,
      action: "submit",
      score_technical: 5,
      score_project: 4,
      score_problem_solving: 4,
      score_communication: 5,
      score_motivation: 5,
      score_overall: 5,
      recommendation: "strong_yes",
      notes: "可以评价",
    },
  }),
  env,
});
assert.equal(response.status, 200);

// Only admins can export, and export contains only selected records.
response = await onAdminRequest({
  request: adminRequest("/api/admin/export", { token: "full-token", method: "POST", body: { applicationIds: [first.id] } }),
  env,
});
assert.equal(response.status, 403);
response = await onAdminRequest({
  request: adminRequest("/api/admin/export", {
    token: "admin-token",
    method: "POST",
    body: { cycle: "2026-autumn", applicationIds: [first.id] },
  }),
  env,
});
assert.equal(response.status, 200);
const csv = await response.text();
assert.match(csv, /甲同学/);
assert.doesNotMatch(csv, /乙同学/);
assert.equal(exportAuditCount, 1);

// Applicant consents and sensitive information checks run before authentication.
function submitRequest(body) {
  return new Request("https://site.test/api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
const applicationPayload = {
  name: "测试同学",
  phone: "13800138000",
  email: "test@example.com",
  grade: "大一",
  track: "embedded",
  second_track: "",
  accept_adjustment: "true",
  hours: "6-10",
  message: "",
  privacyConsent: true,
  crossBorderConsent: true,
};

for (const [patch, expectedError] of [
  [{ privacyConsent: false }, "privacy_consent_required"],
  [{ crossBorderConsent: false }, "cross_border_consent_required"],
  [{ message: "身份证号 11010519491231002X" }, "sensitive_information_detected"],
]) {
  response = await submitApplication({ request: submitRequest({ ...applicationPayload, ...patch }), env });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: expectedError });
}

console.log("worker security regression tests passed");
