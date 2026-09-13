const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STAFF_ROLES = new Set(["admin", "interviewer", "full_interviewer"]);
const APPLICATION_STATUSES = new Set(["已提交", "审核中", "进入沟通", "已通过", "候补", "未通过"]);
const RECOMMENDATIONS = new Set(["strong_yes", "yes", "hold", "no"]);
const SCORE_FIELDS = [
  "score_technical",
  "score_project",
  "score_problem_solving",
  "score_communication",
  "score_motivation",
  "score_overall",
];

const APPLICATION_SELECT = [
  "id",
  "cycle",
  "name",
  "phone",
  "email",
  "grade",
  "track",
  "second_track",
  "accept_adjustment",
  "hours",
  "status",
  "message",
  "source",
  "privacy_consent_version",
  "privacy_consent_at",
  "cross_border_consent_version",
  "cross_border_consent_at",
  "created_at",
  "updated_at",
  "edit_count",
].join(",");

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function normalizeEmail(value) {
  return cleanText(value, 120).toLowerCase();
}

function isValidUuid(value) {
  return UUID_PATTERN.test(value);
}

function maskEmail(email) {
  const [local = "", domain = ""] = String(email || "").split("@");
  if (!domain) return "***";
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

function maskPhone(phone) {
  const value = String(phone || "");
  if (value.length < 7) return "***";
  return `${value.slice(0, 3)}****${value.slice(-4)}`;
}

function getSupabaseBase(env) {
  return String(env.SUPABASE_URL || "").replace(/\/$/, "");
}

function isConfigured(env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY);
}

function anonHeaders(env, extra = {}) {
  return {
    "Content-Type": "application/json",
    apikey: env.SUPABASE_ANON_KEY,
    ...extra,
  };
}

function serviceHeaders(env, extra = {}) {
  return {
    "Content-Type": "application/json",
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    ...extra,
  };
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function serviceRequest(env, table, options = {}) {
  const {
    method = "GET",
    query = {},
    body,
    prefer,
  } = options;
  const params = new URLSearchParams(query);
  const queryString = params.toString();
  const headers = serviceHeaders(env, prefer ? { Prefer: prefer } : {});

  return fetch(`${getSupabaseBase(env)}/rest/v1/${table}${queryString ? `?${queryString}` : ""}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function readRows(response, context) {
  const responseText = await response.text();
  if (!response.ok) {
    console.error(`Admin Supabase ${context} failed`, response.status, responseText);
    throw new Error(`supabase_${context}_failed`);
  }
  if (!responseText) return [];
  try {
    return JSON.parse(responseText);
  } catch {
    console.error(`Admin Supabase ${context} returned invalid JSON`, responseText);
    throw new Error(`supabase_${context}_invalid_json`);
  }
}

async function getStaffByEmail(env, email, includeInactive = false) {
  const query = {
    email: `eq.${email}`,
    select: "email,display_name,role,active,created_at,updated_at",
    limit: "1",
  };
  if (!includeInactive) query.active = "eq.true";

  const rows = await readRows(
    await serviceRequest(env, "staff_profiles", { query }),
    "staff_lookup",
  );
  return rows[0] || null;
}

async function getAllStaff(env) {
  return readRows(
    await serviceRequest(env, "staff_profiles", {
      query: {
        select: "email,display_name,role,active,created_at,updated_at",
        order: "active.desc,role.asc,display_name.asc",
      },
    }),
    "staff_list",
  );
}

async function getAuthUser(env, request) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const accessToken = authorization.slice(7).trim();
  if (!accessToken) return null;

  const response = await fetch(`${getSupabaseBase(env)}/auth/v1/user`, {
    headers: anonHeaders(env, { Authorization: `Bearer ${accessToken}` }),
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  const email = normalizeEmail(user?.email);
  return email ? { email, user, accessToken } : null;
}

async function requireStaff({ env, request, role = null }) {
  if (!isConfigured(env)) {
    return { error: json({ error: "admin_not_configured" }, 500) };
  }

  const authUser = await getAuthUser(env, request);
  if (!authUser) {
    return { error: json({ error: "authentication_required" }, 401) };
  }

  let profile;
  try {
    profile = await getStaffByEmail(env, authUser.email);
  } catch (error) {
    console.error("Admin profile lookup failed", error);
    return { error: json({ error: "database_unavailable" }, 502) };
  }

  if (!profile) {
    return { error: json({ error: "staff_access_denied" }, 403) };
  }
  if (role && profile.role !== role) {
    return { error: json({ error: "insufficient_role" }, 403) };
  }

  return { authUser, profile };
}

async function handleSendCode({ request, env }) {
  if (!isConfigured(env)) return json({ error: "admin_not_configured" }, 500);

  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);
  const email = normalizeEmail(input.email);
  if (!EMAIL_PATTERN.test(email)) return json({ error: "invalid_email" }, 400);

  let staff;
  try {
    staff = await getStaffByEmail(env, email);
  } catch (error) {
    console.error("Admin OTP staff lookup failed", error);
    return json({ error: "database_unavailable" }, 502);
  }

  // 对非工作人员也返回成功，避免暴露内部人员邮箱名单。
  if (!staff) return json({ ok: true }, 200);

  // 工作人员可能还没有申请者账号，先用服务端创建已验证邮箱的 Auth 用户。
  const createUserResponse = await fetch(`${getSupabaseBase(env)}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders(env),
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!createUserResponse.ok && ![409, 422].includes(createUserResponse.status)) {
    const detail = await createUserResponse.text();
    console.error("Admin Auth user creation failed", createUserResponse.status, detail);
  }

  const otpResponse = await fetch(`${getSupabaseBase(env)}/auth/v1/otp`, {
    method: "POST",
    headers: anonHeaders(env),
    body: JSON.stringify({ email, create_user: true }),
  });

  if (otpResponse.status === 429) return json({ error: "email_rate_limited" }, 429);
  if (!otpResponse.ok) {
    console.error("Admin OTP send failed", otpResponse.status, await otpResponse.text());
    return json({ error: "email_send_failed" }, 502);
  }

  return json({ ok: true }, 200);
}

async function handleVerifyCode({ request, env }) {
  if (!isConfigured(env)) return json({ error: "admin_not_configured" }, 500);

  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);
  const email = normalizeEmail(input.email);
  const token = cleanText(input.token, 12);
  if (!EMAIL_PATTERN.test(email)) return json({ error: "invalid_email" }, 400);
  if (!/^\d{6,10}$/.test(token)) return json({ error: "invalid_code" }, 400);

  let verified = null;
  for (const type of ["email", "signup"]) {
    const response = await fetch(`${getSupabaseBase(env)}/auth/v1/verify`, {
      method: "POST",
      headers: anonHeaders(env),
      body: JSON.stringify({ type, email, token }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok && result.access_token) {
      verified = result;
      break;
    }
  }

  if (!verified?.access_token) return json({ error: "invalid_code" }, 400);

  const verifiedEmail = normalizeEmail(verified.user?.email || email);
  let profile;
  try {
    profile = await getStaffByEmail(env, verifiedEmail);
  } catch (error) {
    console.error("Admin login profile lookup failed", error);
    return json({ error: "database_unavailable" }, 502);
  }

  if (!profile) return json({ error: "staff_access_denied" }, 403);

  return json({
    ok: true,
    accessToken: verified.access_token,
    profile,
  });
}

async function handleMe({ request, env }) {
  const context = await requireStaff({ env, request });
  if (context.error) return context.error;
  return json({ ok: true, profile: context.profile });
}

function mapReview(review, staffByEmail) {
  return {
    reviewer_email: review.reviewer_email,
    reviewer_name: review.reviewer_name || staffByEmail.get(review.reviewer_email)?.display_name || review.reviewer_email,
    reviewer_role: review.reviewer_role || staffByEmail.get(review.reviewer_email)?.role || "interviewer",
    score_technical: review.score_technical,
    score_project: review.score_project,
    score_problem_solving: review.score_problem_solving,
    score_communication: review.score_communication,
    score_motivation: review.score_motivation,
    score_overall: review.score_overall,
    recommendation: review.recommendation,
    notes: review.notes || "",
    submitted_at: review.submitted_at,
    updated_at: review.updated_at,
  };
}

async function loadAdminData(env, profile, cycle) {
  const [applicationsResponse, assignmentsResponse, reviewsResponse, staff] = await Promise.all([
    serviceRequest(env, "applications", {
      query: {
        cycle: `eq.${cycle}`,
        select: APPLICATION_SELECT,
        order: "created_at.desc",
      },
    }),
    serviceRequest(env, "interview_assignments", {
      query: {
        select: "id,application_id,interviewer_email,assigned_by,created_at",
        order: "created_at.asc",
      },
    }),
    serviceRequest(env, "interview_reviews", {
      query: {
        select: "id,application_id,reviewer_email,reviewer_name,reviewer_role,score_technical,score_project,score_problem_solving,score_communication,score_motivation,score_overall,recommendation,notes,submitted_at,updated_at",
        order: "updated_at.desc",
      },
    }),
    getAllStaff(env),
  ]);

  const [applications, assignments, reviews] = await Promise.all([
    readRows(applicationsResponse, "application_list"),
    readRows(assignmentsResponse, "assignment_list"),
    readRows(reviewsResponse, "review_list"),
  ]);

  const staffByEmail = new Map(staff.map((item) => [item.email, item]));
  const assignmentsByApplication = new Map();
  const reviewsByApplication = new Map();

  for (const assignment of assignments) {
    if (!assignmentsByApplication.has(assignment.application_id)) {
      assignmentsByApplication.set(assignment.application_id, []);
    }
    assignmentsByApplication.get(assignment.application_id).push(assignment);
  }

  for (const review of reviews) {
    if (!reviewsByApplication.has(review.application_id)) {
      reviewsByApplication.set(review.application_id, []);
    }
    reviewsByApplication.get(review.application_id).push(review);
  }

  const isAdmin = profile.role === "admin";
  const isFullInterviewer = profile.role === "full_interviewer";
  const canViewAll = isAdmin || isFullInterviewer;
  const canViewAllReviews = isAdmin || isFullInterviewer;
  const visibleApplications = applications.filter((application) => {
    if (canViewAll) return true;
    return (assignmentsByApplication.get(application.id) || []).some(
      (assignment) => assignment.interviewer_email === profile.email,
    );
  });

  const candidates = visibleApplications.map((application) => {
    const candidateAssignments = (assignmentsByApplication.get(application.id) || []).map((assignment) => ({
      email: assignment.interviewer_email,
      display_name: staffByEmail.get(assignment.interviewer_email)?.display_name || assignment.interviewer_email,
      assigned_by: assignment.assigned_by,
      created_at: assignment.created_at,
    }));
    const candidateReviews = (reviewsByApplication.get(application.id) || []).map((review) =>
      mapReview(review, staffByEmail),
    );
    const myReview = candidateReviews.find((review) => review.reviewer_email === profile.email) || null;

    return {
      ...application,
      email: isAdmin ? application.email : maskEmail(application.email),
      phone: isAdmin ? application.phone : maskPhone(application.phone),
      assignments: candidateAssignments,
      reviews: canViewAllReviews ? candidateReviews : undefined,
      my_review: myReview,
    };
  });

  const currentApplicationIds = new Set(applications.map((application) => application.id));
  const staffWithCounts = staff.map((member) => ({
    ...member,
    assignment_count: assignments.filter(
      (item) => item.interviewer_email === member.email && currentApplicationIds.has(item.application_id),
    ).length,
  }));

  return {
    cycle,
    profile,
    applications: candidates,
    staff: isAdmin ? staffWithCounts : [],
  };
}

async function handleData({ request, env }) {
  const context = await requireStaff({ env, request });
  if (context.error) return context.error;

  const url = new URL(request.url);
  const cycle = cleanText(url.searchParams.get("cycle") || env.RECRUITMENT_CYCLE || "2026-autumn", 40);
  if (!cycle) return json({ error: "invalid_cycle" }, 400);

  try {
    return json({ ok: true, ...(await loadAdminData(env, context.profile, cycle)) });
  } catch (error) {
    console.error("Admin data load failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
}

async function handleStatus({ request, env }) {
  const context = await requireStaff({ env, request, role: "admin" });
  if (context.error) return context.error;

  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);
  const applicationId = cleanText(input.applicationId, 40);
  const status = cleanText(input.status, 20);
  const note = cleanText(input.note, 500);
  if (!isValidUuid(applicationId)) return json({ error: "invalid_application" }, 400);
  if (!APPLICATION_STATUSES.has(status)) return json({ error: "invalid_status" }, 400);

  let current;
  try {
    const rows = await readRows(
      await serviceRequest(env, "applications", {
        query: { id: `eq.${applicationId}`, select: "id,status" },
      }),
      "status_lookup",
    );
    current = rows[0];
  } catch (error) {
    console.error("Admin status lookup failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
  if (!current) return json({ error: "application_not_found" }, 404);

  try {
    const updated = await readRows(
      await serviceRequest(env, "applications", {
        method: "PATCH",
        query: { id: `eq.${applicationId}`, select: "id,status,updated_at" },
        body: { status },
        prefer: "return=representation",
      }),
      "status_update",
    );

    try {
      await readRows(
        await serviceRequest(env, "application_events", {
          method: "POST",
          body: {
            application_id: applicationId,
            actor_email: context.profile.email,
            event_type: "status_changed",
            from_status: current.status,
            to_status: status,
            note,
          },
          prefer: "return=minimal",
        }),
        "status_event",
      );
    } catch (eventError) {
      console.error("Admin status event insert failed", eventError);
    }

    return json({ ok: true, application: updated[0] || { id: applicationId, status } });
  } catch (error) {
    console.error("Admin status update failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
}

async function handleAssignments({ request, env }) {
  const context = await requireStaff({ env, request, role: "admin" });
  if (context.error) return context.error;

  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);
  const applicationId = cleanText(input.applicationId, 40);
  if (!isValidUuid(applicationId)) return json({ error: "invalid_application" }, 400);

  const requestedEmails = Array.from(
    new Set((Array.isArray(input.interviewerEmails) ? input.interviewerEmails : []).map(normalizeEmail).filter(Boolean)),
  );
  if (requestedEmails.length > 30) return json({ error: "too_many_interviewers" }, 400);

  try {
    const [allStaff, currentAssignments] = await Promise.all([
      getAllStaff(env),
      readRows(
        await serviceRequest(env, "interview_assignments", {
          query: { application_id: `eq.${applicationId}`, select: "interviewer_email" },
        }),
        "assignment_lookup",
      ),
    ]);
    const activeStaffEmails = new Set(allStaff.filter((member) => member.active).map((member) => member.email));
    if (requestedEmails.some((email) => !activeStaffEmails.has(email))) {
      return json({ error: "invalid_interviewer" }, 400);
    }

    const currentEmails = new Set(currentAssignments.map((item) => item.interviewer_email));
    const requestedEmailSet = new Set(requestedEmails);
    const toAdd = requestedEmails.filter((email) => !currentEmails.has(email));
    const toRemove = Array.from(currentEmails).filter((email) => !requestedEmailSet.has(email));

    if (toAdd.length) {
      await readRows(
        await serviceRequest(env, "interview_assignments", {
          method: "POST",
          query: { on_conflict: "application_id,interviewer_email" },
          body: toAdd.map((email) => ({
            application_id: applicationId,
            interviewer_email: email,
            assigned_by: context.profile.email,
          })),
          prefer: "resolution=merge-duplicates,return=minimal",
        }),
        "assignment_insert",
      );
    }

    for (const email of toRemove) {
      await readRows(
        await serviceRequest(env, "interview_assignments", {
          method: "DELETE",
          query: {
            application_id: `eq.${applicationId}`,
            interviewer_email: `eq.${email}`,
          },
          prefer: "return=minimal",
        }),
        "assignment_delete",
      );
    }

    if (toAdd.length || toRemove.length) {
      const addedNames = toAdd.map((email) => allStaff.find((item) => item.email === email)?.display_name || email);
      const removedNames = toRemove.map((email) => allStaff.find((item) => item.email === email)?.display_name || email);
      const eventParts = [];
      if (addedNames.length) eventParts.push(`新增：${addedNames.join("、")}`);
      if (removedNames.length) eventParts.push(`移除：${removedNames.join("、")}`);

      try {
        await readRows(
          await serviceRequest(env, "application_events", {
            method: "POST",
            body: {
              application_id: applicationId,
              actor_email: context.profile.email,
              event_type: "assignments_changed",
              note: eventParts.join("；").slice(0, 500),
            },
            prefer: "return=minimal",
          }),
          "assignment_event",
        );
      } catch (eventError) {
        console.error("Admin assignment event insert failed", eventError);
      }
    }

    return json({ ok: true, interviewerEmails: requestedEmails });
  } catch (error) {
    console.error("Admin assignment update failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
}

async function handleStaff({ request, env }) {
  const context = await requireStaff({ env, request, role: "admin" });
  if (context.error) return context.error;

  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);
  const email = normalizeEmail(input.email);
  const displayName = cleanText(input.displayName, 40);
  const role = cleanText(input.role, 20);
  const active = input.active !== false;
  if (!EMAIL_PATTERN.test(email)) return json({ error: "invalid_email" }, 400);
  if (!displayName) return json({ error: "invalid_display_name" }, 400);
  if (!STAFF_ROLES.has(role)) return json({ error: "invalid_role" }, 400);
  if (email === context.profile.email && (!active || role !== "admin")) {
    return json({ error: "cannot_disable_self" }, 400);
  }

  try {
    const staff = await getAllStaff(env);
    const existing = staff.find((member) => member.email === email);
    if (existing?.role === "admin" && (!active || role !== "admin")) {
      const otherAdmins = staff.filter(
        (member) => member.active && member.role === "admin" && member.email !== email,
      );
      if (!otherAdmins.length) return json({ error: "last_admin" }, 400);
    }

    const rows = await readRows(
      await serviceRequest(env, "staff_profiles", {
        method: "POST",
        query: { on_conflict: "email", select: "email,display_name,role,active,created_at,updated_at" },
        body: { email, display_name: displayName, role, active },
        prefer: "resolution=merge-duplicates,return=representation",
      }),
      "staff_upsert",
    );
    return json({ ok: true, profile: rows[0] || { email, display_name: displayName, role, active } });
  } catch (error) {
    console.error("Admin staff upsert failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
}

function cleanScore(value) {
  if (value === null || value === undefined || value === "") return null;
  const score = Number(value);
  if (!Number.isInteger(score) || score < 1 || score > 5) return undefined;
  return score;
}

async function handleReview({ request, env }) {
  const context = await requireStaff({ env, request });
  if (context.error) return context.error;

  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);
  const applicationId = cleanText(input.applicationId, 40);
  const action = input.action === "submit" ? "submit" : "draft";
  const recommendation = cleanText(input.recommendation, 20) || null;
  const notes = cleanText(input.notes, 2000);
  if (!isValidUuid(applicationId)) return json({ error: "invalid_application" }, 400);
  if (recommendation && !RECOMMENDATIONS.has(recommendation)) {
    return json({ error: "invalid_recommendation" }, 400);
  }

  const scores = {};
  for (const field of SCORE_FIELDS) {
    const score = cleanScore(input[field]);
    if (score === undefined) return json({ error: "invalid_score", field }, 400);
    scores[field] = score;
  }
  if (action === "submit" && (SCORE_FIELDS.some((field) => scores[field] === null) || !recommendation)) {
    return json({ error: "review_incomplete" }, 400);
  }

  try {
    const [assignmentRows, existingRows] = await Promise.all([
      readRows(
        await serviceRequest(env, "interview_assignments", {
          query: {
            application_id: `eq.${applicationId}`,
            interviewer_email: `eq.${context.profile.email}`,
            select: "id",
            limit: "1",
          },
        }),
        "review_assignment_lookup",
      ),
      readRows(
        await serviceRequest(env, "interview_reviews", {
          query: {
            application_id: `eq.${applicationId}`,
            reviewer_email: `eq.${context.profile.email}`,
            select: "submitted_at",
            limit: "1",
          },
        }),
        "review_lookup",
      ),
    ]);

    const canReviewWithoutAssignment =
      context.profile.role === "admin" || context.profile.role === "full_interviewer";
    if (!assignmentRows.length && !canReviewWithoutAssignment) {
      return json({ error: "not_assigned" }, 403);
    }
    if (existingRows[0]?.submitted_at && context.profile.role !== "admin") {
      return json({ error: "review_locked" }, 409);
    }

    const payload = {
      application_id: applicationId,
      reviewer_email: context.profile.email,
      reviewer_name: context.profile.display_name,
      reviewer_role: context.profile.role,
      ...scores,
      recommendation,
      notes,
      submitted_at: action === "submit" ? new Date().toISOString() : existingRows[0]?.submitted_at || null,
    };

    const rows = await readRows(
      await serviceRequest(env, "interview_reviews", {
        method: "POST",
        query: {
          on_conflict: "application_id,reviewer_email",
          select: "application_id,reviewer_email,submitted_at,updated_at",
        },
        body: payload,
        prefer: "resolution=merge-duplicates,return=representation",
      }),
      "review_upsert",
    );

    return json({ ok: true, review: rows[0] || payload });
  } catch (error) {
    console.error("Admin review save failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
}

function escapeCsv(value) {
  let text = String(value ?? "");
  // 防止姓名、邮箱或报名陈述被表格软件当成公式执行。
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function recommendationLabel(value) {
  return {
    strong_yes: "强烈推荐",
    yes: "推荐",
    hold: "待定",
    no: "不推荐",
  }[value] || "";
}

async function handleExport({ request, env }) {
  const context = await requireStaff({ env, request, role: "admin" });
  if (context.error) return context.error;

  const url = new URL(request.url);
  const input = await readJson(request);
  if (!input) return json({ error: "invalid_json" }, 400);

  const requestedIds = Array.isArray(input.applicationIds) ? input.applicationIds : [];
  const applicationIds = Array.from(new Set(requestedIds.map((id) => cleanText(id, 40))));
  if (!applicationIds.length || applicationIds.length > 1000 || applicationIds.some((id) => !isValidUuid(id))) {
    return json({ error: "invalid_selection" }, 400);
  }

  const cycle = cleanText(input.cycle || url.searchParams.get("cycle") || env.RECRUITMENT_CYCLE || "2026-autumn", 40);
  if (!cycle) return json({ error: "invalid_cycle" }, 400);

  try {
    const data = await loadAdminData(env, context.profile, cycle);
    const selectedIds = new Set(applicationIds);
    const applications = data.applications.filter((application) => selectedIds.has(application.id));
    if (!applications.length) return json({ error: "application_not_found" }, 404);

    // 导出行为必须留痕；审计写入失败时不返回 CSV。
    await readRows(
      await serviceRequest(env, "admin_audit_logs", {
        method: "POST",
        body: {
          actor_email: context.profile.email,
          action: "applications_exported",
          target_ids: applications.map((application) => application.id),
          metadata: { cycle, count: applications.length },
        },
        prefer: "return=minimal",
      }),
      "export_audit",
    );

    const headers = [
      "姓名",
      "手机号",
      "邮箱",
      "年级",
      "第一志愿",
      "第二志愿",
      "服从调剂",
      "每天时间",
      "状态",
      "面试官",
      "已提交评价数",
      "平均综合评分",
      "面试结论",
      "报名陈述",
      "隐私声明版本",
      "隐私授权时间",
      "跨境声明版本",
      "跨境授权时间",
      "提交时间",
    ];
    const trackLabels = {
      mechanical: "机械组",
      hardware: "硬件组",
      embedded: "电控组",
      vision: "视觉组",
      promotion: "宣传组",
    };
    const rows = applications.map((application) => {
      const submittedReviews = (application.reviews || []).filter((review) => review.submitted_at);
      const overallScores = submittedReviews
        .map((review) => review.score_overall)
        .filter((score) => Number.isFinite(score));
      const averageScore = overallScores.length
        ? (overallScores.reduce((sum, score) => sum + score, 0) / overallScores.length).toFixed(2)
        : "";
      return [
        application.name,
        application.phone,
        application.email,
        application.grade,
        trackLabels[application.track] || application.track,
        trackLabels[application.second_track] || "",
        application.accept_adjustment ? "是" : "否",
        application.hours,
        application.status,
        application.assignments.map((item) => item.display_name).join("、"),
        submittedReviews.length,
        averageScore,
        submittedReviews.map((review) => recommendationLabel(review.recommendation)).filter(Boolean).join("、"),
        application.message,
        application.privacy_consent_version,
        application.privacy_consent_at,
        application.cross_border_consent_version,
        application.cross_border_consent_at,
        application.created_at,
      ];
    });

    const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
    const safeCycle = cycle.replace(/[^a-zA-Z0-9_-]/g, "_");
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="applications-${safeCycle}-selected-${applications.length}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Admin export failed", error);
    return json({ error: "database_unavailable" }, 502);
  }
}

function methodNotAllowed(allow) {
  return json({ error: "method_not_allowed" }, 405, { Allow: allow });
}

export async function onAdminRequest({ request, env }) {
  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api\/admin/, "") || "/";

  try {
    if (route === "/send-code") {
      return request.method === "POST" ? handleSendCode({ request, env }) : methodNotAllowed("POST");
    }
    if (route === "/verify-code") {
      return request.method === "POST" ? handleVerifyCode({ request, env }) : methodNotAllowed("POST");
    }
    if (route === "/me") {
      return request.method === "GET" ? handleMe({ request, env }) : methodNotAllowed("GET");
    }
    if (route === "/data") {
      return request.method === "GET" ? handleData({ request, env }) : methodNotAllowed("GET");
    }
    if (route === "/status") {
      return request.method === "POST" ? handleStatus({ request, env }) : methodNotAllowed("POST");
    }
    if (route === "/assignments") {
      return request.method === "POST" ? handleAssignments({ request, env }) : methodNotAllowed("POST");
    }
    if (route === "/staff") {
      return request.method === "POST" ? handleStaff({ request, env }) : methodNotAllowed("POST");
    }
    if (route === "/review") {
      return request.method === "POST" ? handleReview({ request, env }) : methodNotAllowed("POST");
    }
    if (route === "/export") {
      return request.method === "POST" ? handleExport({ request, env }) : methodNotAllowed("POST");
    }
    return json({ error: "not_found" }, 404);
  } catch (error) {
    console.error("Admin API unexpected error", error);
    return json({ error: "internal_error" }, 500);
  }
}
