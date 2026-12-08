import { createClient } from '@libsql/client/web';

function getClient() {
  return createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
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
    origin === 'capacitor://localhost'
  ) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const client = getClient();

  try {
    const tracksResult = await client.execute('SELECT * FROM tracks ORDER BY position ASC');
    const catsResult = await client.execute('SELECT * FROM track_categories ORDER BY position ASC');
    const scoresResult = await client.execute(`
      SELECT track_id, SUM(value) as score 
      FROM votes 
      GROUP BY track_id
    `);

    const scores = {};
    scoresResult.rows.forEach(function(row) {
      scores[row.track_id] = Number(row.score);
    });

    // Edge cache for 20s so new tracks/votes appear almost immediately while cutting Function invocations by ~95%
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20, stale-while-revalidate=40');

    return res.status(200).json({
      tracks: tracksResult.rows,
      categories: catsResult.rows,
      scores: scores
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
}

import { createVercelAdapter } from '../_adapter.js';
export const onRequest = createVercelAdapter(handler);
