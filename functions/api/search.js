import { createClient } from '@libsql/client/web';

function getClient() {
  return createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function snippet(text, query, length = 110) {
  if (!text) return '';
  const clean = String(text).replace(/\s+/g, ' ').trim();
  const index = clean.toLowerCase().indexOf(query.toLowerCase());
  if (index <= 0) return clean.slice(0, length);
  const start = Math.max(0, index - 35);
  const end = Math.min(clean.length, index + query.length + 75);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

async function handler(req, res) {
  const origin = req.headers.origin;

  if (
    !origin ||
    origin === 'null' ||
    origin.startsWith('file://') ||
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin === 'http://tauri.localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'https://o-phonkhub.vercel.app' ||
    origin === 'https://phonkhub.vercel.app'
  ) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const type = req.query.type === 'forum' ? 'forum' : 'tracks';
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 8, 1), 20);

  if (q.length < 2) {
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
    return res.status(200).json({ query: q, tracks: [], threads: [] });
  }

  const client = getClient();
  const like = '%' + escapeLike(q) + '%';

  try {
    if (type === 'tracks') {
      const result = await client.execute({
        sql: `SELECT id, youtube_id, title, artist, tags
              FROM tracks
              WHERE title LIKE ? ESCAPE '\\'
                 OR artist LIKE ? ESCAPE '\\'
                 OR COALESCE(tags, '') LIKE ? ESCAPE '\\'
              ORDER BY id ASC
              LIMIT ?`,
        args: [like, like, like, limit],
      });

      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
      return res.status(200).json({
        query: q,
        tracks: result.rows,
        threads: [],
      });
    }

    const threadResult = await client.execute({
      sql: `SELECT t.id, t.title, t.body, t.created_at,
                   c.slug AS category_slug, c.name AS category_name,
                   u.username AS author_username, u.display_name AS author_display_name,
                   (SELECT COUNT(*) FROM forum_replies r WHERE r.thread_id = t.id) AS reply_count
            FROM forum_threads t
            JOIN forum_categories c ON c.id = t.category_id
            JOIN users u ON u.id = t.user_id
            WHERE t.title LIKE ? ESCAPE '\\' OR t.body LIKE ? ESCAPE '\\'
            ORDER BY t.created_at DESC
            LIMIT ?`,
      args: [like, like, limit],
    });

    const threads = threadResult.rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      category_slug: row.category_slug,
      category_name: row.category_name,
      author_username: row.author_username,
      author_display_name: row.author_display_name || row.author_username,
      reply_count: Number(row.reply_count) || 0,
      created_at: row.created_at,
      snippet: snippet(row.body, q),
      matched: 'thread',
    }));

    const seen = new Set(threads.map((t) => t.id));
    if (threads.length < limit) {
      const replyResult = await client.execute({
        sql: `SELECT t.id, t.title, r.body, r.created_at,
                     c.slug AS category_slug, c.name AS category_name,
                     u.username AS author_username, u.display_name AS author_display_name,
                     (SELECT COUNT(*) FROM forum_replies r2 WHERE r2.thread_id = t.id) AS reply_count
              FROM forum_replies r
              JOIN forum_threads t ON t.id = r.thread_id
              JOIN forum_categories c ON c.id = t.category_id
              JOIN users u ON u.id = r.user_id
              WHERE r.body LIKE ? ESCAPE '\\'
              ORDER BY r.created_at DESC
              LIMIT ?`,
        args: [like, limit],
      });

      for (const row of replyResult.rows) {
        const id = Number(row.id);
        if (seen.has(id)) continue;
        seen.add(id);
        threads.push({
          id,
          title: row.title,
          category_slug: row.category_slug,
          category_name: row.category_name,
          author_username: row.author_username,
          author_display_name: row.author_display_name || row.author_username,
          reply_count: Number(row.reply_count) || 0,
          created_at: row.created_at,
          snippet: snippet(row.body, q),
          matched: 'reply',
        });
        if (threads.length >= limit) break;
      }
    }

    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=15');
    return res.status(200).json({
      query: q,
      tracks: [],
      threads,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Search failed' });
  }
}

import { createVercelAdapter } from '../_adapter.js';
export const onRequest = createVercelAdapter(handler);
