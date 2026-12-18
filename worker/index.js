// Serves the rendered Quarto site with the same URLs GitHub Pages used.
// Comments (giscus) are keyed by URL, so /page.html must not redirect to /page.
const HOST = "kurianbenoy.org";

// Static assets ignore Range headers, but Safari needs them to play video.
async function withRange(request, response) {
  if (request.method !== "GET" || response.status !== 200) return response;
  response = new Response(response.body, response);
  response.headers.set("Accept-Ranges", "bytes");

  const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? "");
  if (!match || (!match[1] && !match[2])) return response;
  const ifRange = request.headers.get("If-Range");
  if (ifRange && ifRange !== response.headers.get("ETag")) return response;

  const body = await response.arrayBuffer();
  const size = body.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  if (start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === `www.${HOST}`) {
      url.hostname = HOST;
      url.protocol = "https:";
      return Response.redirect(url.href, 301);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    const asset = (pathname, init = request) => {
      const target = new URL(url);
      target.pathname = pathname;
      return env.ASSETS.fetch(new Request(target, init));
    };

    const path = url.pathname;
    let response;
    if (path.endsWith("/")) {
      response = await asset(`${path}index.html`);
    } else {
      response = await asset(path);
      if (response.status === 404) response = await asset(`${path}.html`);
      if (response.status === 404) {
        const index = await asset(`${path}/index.html`, { method: "HEAD" });
        if (index.ok) {
          // Collapse leading slashes so "//evil.com" can't become a redirect.
          const location = `${path.replace(/^\/+/, "/")}/${url.search}`;
          return new Response(null, { status: 301, headers: { Location: location } });
        }
      }
    }

    if (response.status === 404) {
      const page = await asset("/404.html", { method: request.method });
      response = new Response(page.body, { status: 404, headers: page.headers });
    }

    response = await withRange(request, response);

    // Keep the workers.dev preview out of search results.
    if (url.hostname.endsWith(".workers.dev")) {
      response = new Response(response.body, response);
      response.headers.set("X-Robots-Tag", "noindex");
    }
    return response;
  },
};
