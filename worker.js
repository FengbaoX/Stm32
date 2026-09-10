import { onRequestPost } from "./functions/api/submit.js";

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
          recruitmentCycle: env.RECRUITMENT_CYCLE || "2026-autumn",
        }),
        { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } },
      );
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
