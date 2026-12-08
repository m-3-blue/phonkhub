import { createClient } from '@libsql/client/web';

const SESSION_COOKIE = 'ph_session';

function getClient() {
  return createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
}

function now() {
  return new Date().toISOString();
}

function getSessionToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  const raw = req.headers.cookie || '';
  const parts = raw.split(';');
  for (const part of parts) {
    const [key, ...rest] = part.trim().split('=');
    if (key === SESSION_COOKIE) {
      return rest.join('=') || null;
    }
  }
  return null;
}

async function getCurrentUser(client, req) {
  const token = getSessionToken(req);
  if (!token) return null;

  // Removed unnecessary JOIN on users since we only need s.user_id
  const result = await client.execute({
    sql: `SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?`,
    args: [token, now()],
  });

  if (result.rows.length === 0) return null;
  return { id: result.rows[0].user_id };
}

async function handler(req, res) {
  // 1. CORS SETUP
  const origin = req.headers.origin;

  if (
    !origin || 
    origin === 'null' || 
    origin.startsWith('file://') || 
    origin.includes('localhost') || 
    origin.includes('127.0.0.1') || 
    origin === 'http://tauri.localhost' || 
    origin === 'capacitor://localhost'
  ) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  // 2. Handle preflight
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Fast exit before touching Turso if there is no session token at all
  const token = getSessionToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Log in first' });
  }

  const client = getClient();
  const action = req.query.action;

  try {
    const user = await getCurrentUser(client, req);
    if (!user) return res.status(401).json({ error: 'Log in first' });

    // -------- GET NOTIFICATIONS (1 combined query instead of 2) --------
    if (req.method === 'GET') {
      const result = await client.execute({
        sql: `SELECT 
                n.id, n.type, n.link, n.is_read, n.created_at,
                u.username AS actor_username, u.display_name AS actor_display_name,
                (SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0) AS unread_count
              FROM notifications n
              JOIN users u ON u.id = n.actor_id
              WHERE n.user_id = ?
              ORDER BY n.created_at DESC
              LIMIT 20`,
        args: [user.id, user.id],
      });

      const unreadCount = result.rows.length > 0 ? Number(result.rows[0].unread_count) : 0;
      const notifications = result.rows.map(({ unread_count, ...rest }) => rest);

      // Brief private browser cache so rapid page switches don't re-hit the API within 10s
      res.setHeader('Cache-Control', 'private, max-age=10');

      return res.status(200).json({
        notifications,
        unreadCount,
      });
    }

    // -------- MARK ALL AS READ --------
    if (req.method === 'POST' && action === 'read-all') {
      await client.execute({
        sql: 'UPDATE notifications SET is_read = 1 WHERE user_id = ?',
        args: [user.id],
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Invalid action' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
}

import { createVercelAdapter } from '../_adapter.js';
export const onRequest = createVercelAdapter(handler);
