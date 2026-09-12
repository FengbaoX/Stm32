import { onRequestPost } from "./functions/api/submit.js";
import { onAdminRequest } from "./functions/api/admin.js";
import { sendEmailCode, verifyEmailCode } from "./lib/email-otp.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      if (request.method !== "GET") {
        return new Response(JSON.stringify({ error: "method_not_allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json; charset=utf-8", Allow: "GET" },
        });
      }

      return new Response(
        JSON.stringify({
          ok: true,
          api: "ready",
          supabaseUrlConfigured: Boolean(env.SUPABASE_URL),
          supabaseKeyConfigured: Boolean(env.SUPABASE_ANON_KEY),
          turnstileConfigured: Boolean(env.TURNSTILE_SECRET_KEY),
          turnstileRequired: env.TURNSTILE_REQUIRED === "true",
          turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
          emailOtpConfigured: env.EMAIL_OTP_ENABLED === "true",
          adminConfigured: Boolean(
            env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY,
          ),
          recruitmentCycle: env.RECRUITMENT_CYCLE || "2026-autumn",
        }),
        { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } },
      );
    }

    if (url.pathname.startsWith("/api/admin/")) {
      return onAdminRequest({ request, env, ctx });
    }

    if (url.pathname === "/api/send-email-code") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "method_not_allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json; charset=utf-8", Allow: "POST" },
        });
      }

      return sendEmailCode({ request, env, ctx });
    }

    if (url.pathname === "/api/verify-email-code") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "method_not_allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json; charset=utf-8", Allow: "POST" },
        });
      }

      return verifyEmailCode({ request, env, ctx });
    }

    if (url.pathname === "/api/submit") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "method_not_allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json; charset=utf-8", Allow: "POST" },
        });
      }

      return onRequestPost({ request, env, ctx });
    }

    return env.ASSETS.fetch(request);
  },
};
