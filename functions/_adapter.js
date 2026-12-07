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

    // Build Node-style res object early so CORS headers are ready
    const responseHeaders = new Headers();
    let statusCode = 200;
    let responseBody = null;
    let ended = false;

    // Global CORS for Capacitor (Android/iOS) and Tauri (Windows) WebViews
    const origin = request.headers.get('origin') || '';
    if (
      origin === 'https://phonkhub.online' ||
      origin === 'capacitor://localhost' ||
      origin === 'http://tauri.localhost' ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('https://localhost')
    ) {
      responseHeaders.set('Access-Control-Allow-Origin', origin);
      responseHeaders.set('Access-Control-Allow-Credentials', 'true');
      responseHeaders.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      responseHeaders.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: responseHeaders });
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

    // Ensure CORS headers aren't overwritten with '*' when credentials/origin are used
    if (
      origin === 'https://phonkhub.online' ||
      origin === 'capacitor://localhost' ||
      origin === 'http://tauri.localhost'
    ) {
      responseHeaders.set('Access-Control-Allow-Origin', origin);
      responseHeaders.set('Access-Control-Allow-Credentials', 'true');
    }

    return new Response(responseBody, {
      status: statusCode,
      headers: responseHeaders,
    });
  };
}
