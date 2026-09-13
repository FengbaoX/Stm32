import { verifyEmailSession } from "../../lib/email-otp.js";

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const TRACKS = new Set(["mechanical", "hardware", "embedded", "vision", "promotion"]);
const HOURS = new Set(["4-6", "6-10", "10+"]);
const GRADES = new Set(["大一", "大二", "大三", "大四", "研究生"]);
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SENSITIVE_TEXT_PATTERNS = [
  /(?:\d[ -]?){16,19}/,
  /[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx]/,
  /(身份证|银行卡|信用卡|社保卡|医保卡|护照号|病历|诊断书|医疗记录|家庭住址|详细住址)/i,
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    console.error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
    return json({ error: "server_not_configured" }, 500);
  }

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 20_000) return json({ error: "payload_too_large" }, 413);

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  if (cleanText(input.website, 200)) return json({ error: "spam_detected" }, 400);
  if (input.privacyConsent !== true && input.privacyConsent !== "true") {
    return json({ error: "privacy_consent_required" }, 400);
  }
  if (input.crossBorderConsent !== true && input.crossBorderConsent !== "true") {
    return json({ error: "cross_border_consent_required" }, 400);
  }

  const adjustmentRaw = input.accept_adjustment;
  if (![true, false, "true", "false"].includes(adjustmentRaw)) {
    return json({ error: "invalid_adjustment" }, 400);
  }

  const application = {
    cycle: cleanText(env.RECRUITMENT_CYCLE || "2026-autumn", 40),
    name: cleanText(input.name, 40),
    phone: cleanText(input.phone, 20).replace(/[\s-]/g, ""),
    email: cleanText(input.email, 120).toLowerCase(),
    grade: cleanText(input.grade, 20),
    track: cleanText(input.track, 30),
    second_track: cleanText(input.second_track, 30) || null,
    accept_adjustment: adjustmentRaw === true || adjustmentRaw === "true",
    hours: cleanText(input.hours, 20),
    message: cleanText(input.message, 800),
    source: cleanText(input.source, 500),
    privacy_consent_version: "2026-09-13-v2",
    privacy_consent_at: new Date().toISOString(),
    cross_border_consent_version: "2026-09-13-v1",
    cross_border_consent_at: new Date().toISOString(),
  };

  if (application.name.length < 2) return json({ error: "invalid_name" }, 400);
  if (!PHONE_PATTERN.test(application.phone)) return json({ error: "invalid_phone" }, 400);
  if (!EMAIL_PATTERN.test(application.email)) return json({ error: "invalid_email" }, 400);
  if (!GRADES.has(application.grade)) return json({ error: "invalid_grade" }, 400);
  if (!TRACKS.has(application.track)) return json({ error: "invalid_track" }, 400);
  if (application.second_track && !TRACKS.has(application.second_track)) {
    return json({ error: "invalid_second_track" }, 400);
  }
  if (application.second_track === application.track) {
    return json({ error: "invalid_second_track" }, 400);
  }
  if (!HOURS.has(application.hours)) return json({ error: "invalid_hours" }, 400);
  if (SENSITIVE_TEXT_PATTERNS.some((pattern) => pattern.test(application.message))) {
    return json({ error: "sensitive_information_detected" }, 400);
  }

  let emailVerificationToken = "";
  if (env.EMAIL_OTP_ENABLED === "true") {
    emailVerificationToken = cleanText(input.emailVerificationToken, 4096);
    const verifiedEmail = await verifyEmailSession(env, emailVerificationToken);
    if (!verifiedEmail || verifiedEmail !== application.email) {
      return json({ error: "email_verification_required" }, 401);
    }
  }

  if (env.TURNSTILE_SECRET_KEY && env.EMAIL_OTP_ENABLED !== "true") {
    const token = cleanText(input.turnstileToken, 2048);
    if (!token) return json({ error: "captcha_required" }, 400);

    const verificationBody = new URLSearchParams({
      secret: env.TURNSTILE_SECRET_KEY,
      response: token,
    });

    let verificationResponse;
    try {
      verificationResponse = await fetch(TURNSTILE_VERIFY_URL, {
        method: "POST",
        body: verificationBody,
      });
    } catch (error) {
      console.error("Turnstile verification request failed", error);
      return json({ error: "captcha_unavailable" }, 502);
    }

    const verification = await verificationResponse.json().catch(() => ({ success: false }));
    if (!verification.success) {
      console.warn("Turnstile verification failed", verification["error-codes"] || []);
      return json({ error: "captcha_failed" }, 400);
    }
  }

  const baseUrl = String(env.SUPABASE_URL).replace(/\/$/, "");
  const authToken = emailVerificationToken || env.SUPABASE_ANON_KEY;
  const headers = {
    "Content-Type": "application/json",
    apikey: env.SUPABASE_ANON_KEY,
    Authorization: `Bearer ${authToken}`,
  };

  if (emailVerificationToken) {
    const filters = new URLSearchParams({
      cycle: `eq.${application.cycle}`,
      email: `eq.${application.email}`,
    });

    let existingResponse;
    try {
      existingResponse = await fetch(`${baseUrl}/rest/v1/applications?${filters.toString()}&select=id`, { headers });
    } catch (error) {
      console.error("Supabase lookup failed", error);
      return json({ error: "database_unreachable" }, 502);
    }

    if (!existingResponse.ok) {
      console.error("Supabase lookup failed", existingResponse.status, await existingResponse.text());
      return json({ error: "database_permission_error" }, 502);
    }

    const existing = await existingResponse.json().catch(() => []);
    if (Array.isArray(existing) && existing.length > 0) {
      const updatePayload = { ...application };
      delete updatePayload.cycle;
      delete updatePayload.email;
      delete updatePayload.privacy_consent_version;
      delete updatePayload.privacy_consent_at;
      delete updatePayload.cross_border_consent_version;
      delete updatePayload.cross_border_consent_at;

      let updateResponse;
      try {
        updateResponse = await fetch(`${baseUrl}/rest/v1/applications?${filters.toString()}`, {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=minimal" },
          body: JSON.stringify(updatePayload),
        });
      } catch (error) {
        console.error("Supabase update failed", error);
        return json({ error: "database_unreachable" }, 502);
      }

      if (updateResponse.status === 409) return json({ error: "duplicate_application" }, 409);
      if (!updateResponse.ok) {
        console.error("Supabase update failed", updateResponse.status, await updateResponse.text());
        return json({ error: "database_error" }, 500);
      }

      return json({ ok: true, action: "updated" }, 200);
    }
  }

  let response;
  try {
    response = await fetch(`${baseUrl}/rest/v1/applications`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify(application),
    });
  } catch (error) {
    console.error("Supabase request failed", error);
    return json({ error: "database_unreachable" }, 502);
  }

  if (response.status === 409) return json({ error: "duplicate_application" }, 409);
  if (!response.ok) {
    console.error("Supabase insert failed", response.status, await response.text());
    return json({ error: "database_error" }, 500);
  }

  return json({ ok: true, action: "created" }, 201);
}
