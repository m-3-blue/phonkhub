// functions/_adapter.js
export function createVercelAdapter(handler) {
  return async (context) => {
    const { request, env } = context;
    const url = new URL(request.url);

    // Expose Cloudflare env vars to process.env so your existing code works unchanged
    if (env) {
      for (const [key, value] of Object.entries(env)) {
        if (typeof value === 'string') {
          process.env[key] = value;
        }
      }
    }

    // Parse query params
    const query = Object.fromEntries(url.searchParams.entries());

    // Parse body if POST/PUT/PATCH/DELETE
    let body = {};
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
      const contentType = request.headers.get('content-type') || '';
      try {
        if (contentType.includes('application/json')) {
          body = await request.json();
        } else if (contentType.includes('application/x-www-form-urlencoded')) {
          const formData = await request.formData();
          body = Object.fromEntries(formData.entries());
        }
      } catch (e) {
        body = {};
      }
    }

    // Build Node-style req object
    const headersObj = {};
    request.headers.forEach((v, k) => {
      headersObj[k.toLowerCase()] = v;
    });

    const req = {
      method: request.method,
      url: request.url,
      headers: headersObj,
      query,
      body,
      rawRequest: request,
      cfEnv: env,
    };

    // Build Node-style res object
    const responseHeaders = new Headers();
    let statusCode = 200;
    let responseBody = null;
    let ended = false;

    const res = {
      setHeader(name, value) {
        if (Array.isArray(value)) {
          value.forEach((v) => responseHeaders.append(name, v));
        } else {
          responseHeaders.set(name, value);
        }
        return res;
      },
      getHeader(name) {
        return responseHeaders.get(name);
      },
      status(code) {
        statusCode = code;
        return res;
      },
      json(data) {
        if (!responseHeaders.has('Content-Type')) {
          responseHeaders.set('Content-Type', 'application/json');
        }
        responseBody = JSON.stringify(data);
        ended = true;
        return res;
      },
      send(data) {
        if (typeof data === 'object' && data !== null) {
          return res.json(data);
        }
        responseBody = String(data);
        ended = true;
        return res;
      },
      end(data) {
        if (data !== undefined) responseBody = String(data);
        ended = true;
        return res;
      },
    };

    await handler(req, res);

    return new Response(responseBody, {
      status: statusCode,
      headers: responseHeaders,
    });
  };
}
