const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function cleanText(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function supabaseHeaders(env) {
  return {
    "Content-Type": "application/json",
    apikey: env.SUPABASE_ANON_KEY,
    Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
  };
}

async function verifyTurnstile(request, env, token) {
  if (!env.TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;

  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  });
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For")?.split(",")[0];
  if (ip) body.set("remoteip", ip.trim());

  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body });
    const result = await response.json();
    return result.success === true;
  } catch (error) {
    console.error("Turnstile verification failed", error);
    return false;
  }
}

export async function sendEmailCode({ request, env }) {
  if (env.EMAIL_OTP_ENABLED !== "true") return json({ error: "email_otp_disabled" }, 503);
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ error: "supabase_not_configured" }, 500);

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const email = cleanText(input.email, 120).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return json({ error: "invalid_email" }, 400);

  const turnstileToken = cleanText(input.turnstileToken, 2048);
  if (!(await verifyTurnstile(request, env, turnstileToken))) {
    return json({ error: "captcha_failed" }, 400);
  }

  const response = await fetch(`${String(env.SUPABASE_URL).replace(/\/$/, "")}/auth/v1/otp`, {
    method: "POST",
    headers: supabaseHeaders(env),
    body: JSON.stringify({ email, create_user: true }),
  });

  if (response.status === 429) return json({ error: "email_rate_limited" }, 429);
  if (response.status === 422) {
    console.error("Supabase OTP send rejected", response.status, await response.text());
    return json({ error: "email_signup_disabled" }, 422);
  }
  if (response.status === 400) {
    console.error("Supabase OTP request invalid", response.status, await response.text());
    return json({ error: "email_request_rejected" }, 400);
  }
  if (!response.ok) {
    console.error("Supabase OTP send failed", response.status, await response.text());
    return json({ error: "email_smtp_error" }, 502);
  }

  return json({ ok: true }, 200);
}

export async function verifyEmailCode({ request, env }) {
  if (env.EMAIL_OTP_ENABLED !== "true") return json({ error: "email_otp_disabled" }, 503);
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ error: "supabase_not_configured" }, 500);

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const email = cleanText(input.email, 120).toLowerCase();
  const token = cleanText(input.token, 12);
  if (!EMAIL_PATTERN.test(email)) return json({ error: "invalid_email" }, 400);
  if (!/^\d{6,10}$/.test(token)) return json({ error: "invalid_code" }, 400);

  const verifyUrl = `${String(env.SUPABASE_URL).replace(/\/$/, "")}/auth/v1/verify`;
  let response;
  let result = {};

  // Existing users receive the Magic Link OTP template, while new users may
  // receive the Confirm sign-up OTP template. Supabase uses a different type
  // for each flow, so try both without asking the user to choose.
  for (const type of ["email", "signup"]) {
    response = await fetch(verifyUrl, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({ type, email, token }),
    });
    result = await response.json().catch(() => ({}));
    if (response.ok && result.access_token) break;
  }

  if (!response?.ok || !result.access_token) {
    return json({ error: "invalid_code" }, 400);
  }

  let existingApplication = null;
  try {
    const filters = new URLSearchParams({
      cycle: `eq.${env.RECRUITMENT_CYCLE || "2026-autumn"}`,
      email: `eq.${email}`,
      select: "name,phone,email,grade,track,hours,message",
      limit: "1",
    });
    const existingResponse = await fetch(
      `${String(env.SUPABASE_URL).replace(/\/$/, "")}/rest/v1/applications?${filters.toString()}`,
      {
        headers: {
          apikey: env.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${result.access_token}`,
        },
      },
    );
    if (existingResponse.ok) {
      const rows = await existingResponse.json();
      existingApplication = Array.isArray(rows) ? rows[0] || null : null;
    }
  } catch (error) {
    console.warn("Existing application lookup failed", error);
  }

  return json({ ok: true, accessToken: result.access_token, application: existingApplication }, 200);
}

export async function verifyEmailSession(env, accessToken) {
  if (!accessToken) return null;

  const response = await fetch(`${String(env.SUPABASE_URL).replace(/\/$/, "")}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) return null;
  const user = await response.json().catch(() => ({}));
  return cleanText(user.email, 120).toLowerCase() || null;
}
