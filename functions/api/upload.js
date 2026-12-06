import { createClient } from '@libsql/client/web';

const SESSION_COOKIE = 'ph_session';

function getSessionToken(request) {
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === SESSION_COOKIE) return rest.join('=') || null;
  }
  return null;
}

function getCorsHeaders(request) {
  const origin = request.headers.get('origin');
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };

  if (
    !origin ||
    origin === 'null' ||
    origin.startsWith('file://') ||
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin === 'http://tauri.localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'https://vercel.app' ||
    origin === 'https://vercel.app'
  ) {
    headers['Access-Control-Allow-Origin'] = '*';
  } else {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

export async function onRequest(context) {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
  }

  const token = getSessionToken(request);
  if (!token) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
  }

  const client = createClient({
    url: env.TURSO_DATABASE_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });

  try {
    const session = await client.execute({
      sql: `SELECT u.id, u.is_admin, u.is_booster FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`,
      args: [token, new Date().toISOString()],
    });

    if (session.rows.length === 0) {
      return Response.json({ error: 'Session expired' }, { status: 401, headers: corsHeaders });
    }

    const user = session.rows[0];
    if (user.is_admin !== 1 && user.is_booster !== 1) {
      return Response.json(
        { error: 'Only admins and boosters can upload images.' },
        { status: 403, headers: corsHeaders }
      );
    }

    let fileData;
    let contentType;
    let originalFilename;
    let type;

    const contentTypeHeader = request.headers.get('content-type') || '';

    if (contentTypeHeader.includes('application/json')) {
      // --- APP FLOW (Tauri / Capacitor Base64 JSON) ---
      const parsedBody = await request.json();
      const { file, type: imgType, filename } = parsedBody;

      if (!file || !imgType) {
        return Response.json({ error: 'Missing file data' }, { status: 400, headers: corsHeaders });
      }
      if (imgType !== 'avatar' && imgType !== 'banner') {
        return Response.json({ error: 'Invalid type' }, { status: 400, headers: corsHeaders });
      }

      const base64Data = file.replace(/^data:image\/\w+;base64,/, '');
      const binaryString = atob(base64Data);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      fileData = bytes;
      contentType = 'image/jpeg';
      originalFilename = filename || 'image.jpg';
      type = imgType;
    } else {
      // --- WEBSITE FLOW (Native FormData) ---
      const formData = await request.formData();
      const fileObj = formData.get('file');
      type = formData.get('type');

      if (!fileObj || typeof fileObj === 'string') {
        return Response.json({ error: 'No file provided' }, { status: 400, headers: corsHeaders });
      }
      if (type !== 'avatar' && type !== 'banner') {
        return Response.json({ error: 'Invalid type' }, { status: 400, headers: corsHeaders });
      }

      fileData = await fileObj.arrayBuffer();
      contentType = fileObj.type || 'application/octet-stream';
      originalFilename = fileObj.name || 'upload.png';
    }

    // Upload directly to Cloudflare R2 bucket binding (env.BUCKET)
    const randomSuffix = Math.random().toString(36).substring(2, 8);
    const finalFilename = `${type}-${user.id}-${Date.now()}-${randomSuffix}-${originalFilename}`;

    await env.BUCKET.put(finalFilename, fileData, {
      httpMetadata: { contentType },
    });

    const publicUrl = `${env.R2_PUBLIC_URL.replace(/\/$/, '')}/${finalFilename}`;

    // Update Turso database
    const column = type === 'avatar' ? 'avatar_url' : 'banner_url';
    await client.execute({
      sql: `UPDATE users SET ${column} = ? WHERE id = ?`,
      args: [publicUrl, user.id],
    });

    return Response.json({ url: publicUrl }, { status: 200, headers: corsHeaders });
  } catch (err) {
    console.error('Upload Error:', err);
    return Response.json({ error: err.message || 'Upload failed' }, { status: 500, headers: corsHeaders });
  }
}
