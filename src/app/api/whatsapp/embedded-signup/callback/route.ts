// ============================================================
// Redirect target for the WhatsApp Embedded Signup popup.
//
// The CRM opens Meta's OAuth dialog itself (not through the Facebook JS
// SDK), with redirect_uri pointing here. Meta redirects the popup back
// with ?code=…&state=…; this page hands both to the CRM window that
// opened it (same origin only) and closes. The server later exchanges
// the code with exactly this redirect_uri, which Meta requires.
//
// The URL must be listed under the Meta app's Facebook Login for
// Business → Settings → Valid OAuth Redirect URIs.
// ============================================================

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const payload = {
    type: 'WA_ES_CODE',
    code: url.searchParams.get('code'),
    state: url.searchParams.get('state'),
    error: url.searchParams.get('error_description') || url.searchParams.get('error'),
  }
  // JSON inside <script>: escape "<" so the payload cannot close the tag.
  const json = JSON.stringify(payload).replace(/</g, '\\u003c')
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Connecting WhatsApp…</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px">
<p id="m">Finishing the WhatsApp connection… you can close this window.</p>
<script>
(function () {
  var data = ${json};
  try {
    if (window.opener) {
      window.opener.postMessage(data, window.location.origin);
      setTimeout(function () { window.close(); }, 300);
    } else {
      document.getElementById('m').textContent = 'Please return to the CRM window and try again.';
    }
  } catch (e) {}
})();
</script></body></html>`
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
