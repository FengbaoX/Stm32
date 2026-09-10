import { onRequestPost } from "./functions/api/submit.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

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
