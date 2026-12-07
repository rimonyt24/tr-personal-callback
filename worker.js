export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { ...cors, "Content-Type": "application/json" },
      });

    const xml = (body) =>
      new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, {
        headers: { "Content-Type": "text/xml" },
      });

    try {
      // ১. ইনকামিং মিসড কল ওয়েবহুক (ক্লাউড ভয়েস গেটওয়ে এখানে হিট করবে)
      if (url.pathname === "/voice/incoming" && request.method === "POST") {
        const formData = await request.formData();
        const caller = (formData.get("From") || "").toString();
        const settings = await env.DB.prepare("SELECT * FROM settings WHERE id = 1").first();

        const cleanCaller = caller.replace(/\D/g, "").slice(-10);
        const cleanAdmin = settings.admin_number.replace(/\D/g, "").slice(-10);

        if (!settings || settings.is_active !== 1 || cleanCaller !== cleanAdmin) {
          await env.DB.prepare("INSERT INTO call_logs (caller_number, status) VALUES (?, 'REJECTED')")
            .bind(caller).run();
          return xml("<Reject/>");
        }

        await env.DB.prepare("INSERT INTO call_logs (caller_number, status) VALUES (?, 'CALLBACK_SENT')")
          .bind(caller).run();

        // ক্লাউড গেটওয়ে API দিয়ে অ্যাডমিনকে কলব্যাক ট্রিগার করা
        if (settings.gateway_account_sid && settings.gateway_auth_token) {
          const auth = btoa(`${settings.gateway_account_sid}:${settings.gateway_auth_token}`);
          const callbackBody = new URLSearchParams({
            To: settings.admin_number,
            From: settings.sip_number,
            Url: `${url.origin}/voice/ivr`,
          });

          await fetch(`${settings.gateway_api_url}/Accounts/${settings.gateway_account_sid}/Calls.json`, {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: callbackBody,
          });
        }

        // মিসড কল সাথে সাথে কেটে দেবে
        return xml("<Reject/>");
      }

      // ২. অ্যাডমিন কলব্যাক রিসিভ করলে নাম্বার ইনপুট ও # চাপা
      if (url.pathname === "/voice/ivr") {
        return xml(`
          <Gather action="${url.origin}/voice/bridge" method="POST" finishOnKey="#" timeout="15">
            <Say language="en-US">Please enter the destination number followed by hash.</Say>
          </Gather>
          <Hangup/>
        `);
      }

      // ৩. # চাপার পর টার্গেট নাম্বারে কল কানেক্ট (Bridge) করা
      if (url.pathname === "/voice/bridge" && request.method === "POST") {
        const formData = await request.formData();
        const digits = (formData.get("Digits") || "").toString().replace(/\D/g, "");
        const settings = await env.DB.prepare("SELECT sip_number FROM settings WHERE id = 1").first();

        if (!digits) return xml("<Hangup/>");

        await env.DB.prepare(
          "UPDATE call_logs SET target_number = ?, status = 'CONNECTED' WHERE id = (SELECT MAX(id) FROM call_logs)"
        ).bind(digits).run();

        const formattedTarget = digits.startsWith("88") ? `+${digits}` : `+88${digits}`;
        return xml(`<Dial callerId="${settings.sip_number}">${formattedTarget}</Dial>`);
      }

      // ৪. ড্যাশবোর্ড API (GET)
      if (url.pathname === "/api/dashboard" && request.method === "GET") {
        const settings = await env.DB.prepare(
          "SELECT admin_number, sip_number, gateway_account_sid, gateway_api_url, is_active FROM settings WHERE id = 1"
        ).first();
        const { results: logs } = await env.DB.prepare("SELECT * FROM call_logs ORDER BY id DESC LIMIT 20").all();
        return json({ settings, logs });
      }

      // ৫. ড্যাশবোর্ড সেটিংস আপডেট API (POST)
      if (url.pathname === "/api/settings" && request.method === "POST") {
        const body = await request.json();
        const current = await env.DB.prepare("SELECT api_secret FROM settings WHERE id = 1").first();

        if (body.api_secret !== current.api_secret) {
          return json({ ok: false, message: "ভুল API Secret দিয়েছেন!" }, 403);
        }

        await env.DB.prepare(
          `UPDATE settings SET 
            admin_number = ?, 
            gateway_account_sid = ?, 
            gateway_auth_token = COALESCE(NULLIF(?, ''), gateway_auth_token),
            gateway_api_url = ?,
            is_active = ? 
          WHERE id = 1`
        ).bind(
          body.admin_number,
          body.gateway_account_sid || "",
          body.gateway_auth_token || "",
          body.gateway_api_url || "https://api.twilio.com/2010-04-01",
          body.is_active ? 1 : 0
        ).run();

        return json({ ok: true, message: "ক্লাউড সেটিংস সেভ হয়েছে!" });
      }

      return json({ status: "TR 100% Cloud Callback API Active" });
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  },
};
