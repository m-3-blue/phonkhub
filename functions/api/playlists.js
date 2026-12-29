import { createClient } from '@libsql/client/web';
import { containsDisallowedLanguage, DISALLOWED_LANGUAGE_ERROR, DISALLOWED_LANGUAGE_CODE } from '../_moderation.js';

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

  const result = await client.execute({
    sql: `SELECT u.id, u.username, u.display_name FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.token = ? AND s.expires_at > ?`,
    args: [token, now()],
  });

  if (result.rows.length === 0) return null;
  return {
    id: Number(result.rows[0].id),
    username: result.rows[0].username,
    display_name: result.rows[0].display_name || result.rows[0].username,
  };
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function canViewPlaylist(playlist, user) {
  if (!playlist) return false;
  if (user && Number(playlist.user_id) === user.id) return true;
  return Number(playlist.is_public) === 1;
}

function canEditPlaylist(playlist, user, isSaved) {
  if (!user) return false;
  if (Number(playlist.user_id) === user.id) return true;
  return Number(playlist.is_public) === 1 && isSaved;
}

async function handler(req, res) {
  // CORS setup (matches the rest of the API for app clients)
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

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const client = getClient();
  const action = req.query.action;
  const user = await getCurrentUser(client, req);
  const userId = user ? user.id : -1;

  try {
    // --- MY PLAYLISTS + SAVED PUBLIC PLAYLISTS ---
    if (action === 'list' && req.method === 'GET') {
      if (!user) return res.status(401).json({ error: 'Log in first' });

      const owned = await client.execute({
        sql: `SELECT p.id, p.name, p.is_public, p.created_at, p.updated_at, p.user_id,
                     u.username AS owner_username, u.display_name AS owner_display_name,
                     1 AS is_owner, 0 AS is_saved,
                     (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count
              FROM playlists p
              JOIN users u ON u.id = p.user_id
              WHERE p.user_id = ?
              ORDER BY p.created_at DESC`,
        args: [user.id],
      });

      const saved = await client.execute({
        sql: `SELECT p.id, p.name, p.is_public, p.created_at, p.updated_at, p.user_id,
                     u.username AS owner_username, u.display_name AS owner_display_name,
                     0 AS is_owner, 1 AS is_saved,
                     (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count
              FROM playlist_saves ps
              JOIN playlists p ON p.id = ps.playlist_id
              JOIN users u ON u.id = p.user_id
              WHERE ps.user_id = ? AND p.is_public = 1 AND p.user_id <> ?
              ORDER BY ps.added_at DESC`,
        args: [user.id, user.id],
      });

      return res.status(200).json({
        playlists: owned.rows,
        savedPlaylists: saved.rows,
      });
    }

    // --- PUBLIC PLAYLIST DISCOVERY ---
    if (action === 'public' && req.method === 'GET') {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const like = '%' + escapeLike(q) + '%';
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);

      const result = await client.execute({
        sql: `SELECT p.id, p.name, p.is_public, p.created_at, p.updated_at,
                     u.id AS owner_id, u.username AS owner_username,
                     u.display_name AS owner_display_name,
                     (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count,
                     CASE WHEN EXISTS (
                       SELECT 1 FROM playlist_saves ps WHERE ps.playlist_id = p.id AND ps.user_id = ?
                     ) THEN 1 ELSE 0 END AS is_saved,
                     CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS is_owner
              FROM playlists p
              JOIN users u ON u.id = p.user_id
              WHERE p.is_public = 1
                AND (? = '' OR p.name LIKE ? ESCAPE '\\'
                     OR u.username LIKE ? ESCAPE '\\'
                     OR u.display_name LIKE ? ESCAPE '\\')
              ORDER BY COALESCE(p.updated_at, p.created_at) DESC
              LIMIT ?`,
        args: [userId, userId, q, like, like, like, limit],
      });

      return res.status(200).json({ playlists: result.rows });
    }

    // --- PUBLIC PLAYLISTS FOR A PROFILE ---
    if (action === 'user-public' && req.method === 'GET') {
      const username = typeof req.query.username === 'string' ? req.query.username : '';
      if (!username) return res.status(400).json({ error: 'Missing username' });

      const result = await client.execute({
        sql: `SELECT p.id, p.name, p.is_public, p.created_at, p.updated_at,
                     u.id AS owner_id, u.username AS owner_username,
                     u.display_name AS owner_display_name,
                     (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count,
                     CASE WHEN EXISTS (
                       SELECT 1 FROM playlist_saves ps WHERE ps.playlist_id = p.id AND ps.user_id = ?
                     ) THEN 1 ELSE 0 END AS is_saved,
                     CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS is_owner
              FROM playlists p
              JOIN users u ON u.id = p.user_id
              WHERE u.username = ? AND p.is_public = 1
              ORDER BY COALESCE(p.updated_at, p.created_at) DESC`,
        args: [userId, userId, username],
      });

      return res.status(200).json({ playlists: result.rows });
    }

    // --- VIEW A PLAYLIST ---
    if (action === 'view' && req.method === 'GET') {
      const playlistId = parseInt(req.query.id, 10);
      if (!playlistId) return res.status(400).json({ error: 'Missing playlist ID' });

      const playlistResult = await client.execute({
        sql: `SELECT p.id, p.name, p.is_public, p.created_at, p.updated_at, p.user_id,
                     u.username AS owner_username, u.display_name AS owner_display_name
              FROM playlists p
              JOIN users u ON u.id = p.user_id
              WHERE p.id = ?`,
        args: [playlistId],
      });

      if (playlistResult.rows.length === 0) {
        return res.status(404).json({ error: 'Playlist not found' });
      }

      const playlist = playlistResult.rows[0];
      if (!canViewPlaylist(playlist, user)) {
        return res.status(403).json({ error: 'This playlist is private' });
      }

      let isSaved = false;
      if (user && Number(playlist.user_id) !== user.id && Number(playlist.is_public) === 1) {
        const saveResult = await client.execute({
          sql: 'SELECT 1 FROM playlist_saves WHERE user_id = ? AND playlist_id = ?',
          args: [user.id, playlistId],
        });
        isSaved = saveResult.rows.length > 0;
      }

      const tracksResult = await client.execute({
        sql: `SELECT t.id, t.youtube_id, t.title, t.artist, t.position, t.tags,
                     pt.added_at, pt.added_by,
                     au.username AS added_by_username,
                     au.display_name AS added_by_display_name
              FROM playlist_tracks pt
              JOIN tracks t ON t.id = pt.track_id
              LEFT JOIN users au ON au.id = pt.added_by
              WHERE pt.playlist_id = ?
              ORDER BY pt.added_at DESC, pt.id DESC`,
        args: [playlistId],
      });

      const tracks = tracksResult.rows.map((row) => {
        const addedBy = row.added_by === null ? null : Number(row.added_by);
        return {
          ...row,
          added_by: addedBy,
          can_remove: !!user && addedBy === user.id,
        };
      });

      const isOwner = !!user && Number(playlist.user_id) === user.id;
      const revision = [
        playlist.updated_at || '',
        Number(playlist.is_public) === 1 ? 1 : 0,
        isSaved ? 1 : 0,
        isOwner ? 1 : 0,
        tracks.length,
        tracks.length > 0 ? tracks[0].added_at || '' : '',
      ].join(':');

      return res.status(200).json({
        playlist: {
          id: Number(playlist.id),
          name: playlist.name,
          is_public: Number(playlist.is_public),
          created_at: playlist.created_at,
          updated_at: playlist.updated_at,
          user_id: Number(playlist.user_id),
          owner: {
            id: Number(playlist.user_id),
            username: playlist.owner_username,
            display_name: playlist.owner_display_name || playlist.owner_username,
          },
        },
        playlistName: playlist.name,
        is_owner: isOwner,
        is_saved: isSaved,
        is_editable: canEditPlaylist(playlist, user, isSaved),
        revision,
        tracks,
      });
    }

    // --- CREATE ---
    if (action === 'create' && req.method === 'POST') {
      if (!user) return res.status(401).json({ error: 'Log in first' });
      const { name, is_public } = req.body || {};
      if (!name || typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({ error: 'Playlist name required' });
      }
      if (name.trim().length > 50) {
        return res.status(400).json({ error: 'Name too long' });
      }
      if (containsDisallowedLanguage(name)) {
        return res.status(400).json({ error: DISALLOWED_LANGUAGE_ERROR, code: DISALLOWED_LANGUAGE_CODE });
      }

      const result = await client.execute({
        sql: 'INSERT INTO playlists (user_id, name, is_public, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        args: [user.id, name.trim(), is_public ? 1 : 0, now(), now()],
      });

      return res.status(200).json({
        ok: true,
        id: Number(result.lastInsertRowid),
        name: name.trim(),
      });
    }

    // --- DELETE (owner only) ---
    if (action === 'delete' && req.method === 'POST') {
      if (!user) return res.status(401).json({ error: 'Log in first' });
      const playlistId = parseInt((req.body || {}).id, 10);
      if (!playlistId) return res.status(400).json({ error: 'Missing playlist ID' });

      const ownCheck = await client.execute({
        sql: 'SELECT id FROM playlists WHERE id = ? AND user_id = ?',
        args: [playlistId, user.id],
      });
      if (ownCheck.rows.length === 0) return res.status(403).json({ error: 'Not authorized' });

      await client.execute({ sql: 'DELETE FROM playlist_saves WHERE playlist_id = ?', args: [playlistId] });
      await client.execute({ sql: 'DELETE FROM playlist_tracks WHERE playlist_id = ?', args: [playlistId] });
      await client.execute({ sql: 'DELETE FROM playlists WHERE id = ?', args: [playlistId] });

      return res.status(200).json({ ok: true });
    }

    // --- PUBLIC / PRIVATE TOGGLE (owner only) ---
    if (action === 'toggle-public' && req.method === 'POST') {
      if (!user) return res.status(401).json({ error: 'Log in first' });
      const body = req.body || {};
      const playlistId = parseInt(body.id, 10);
      if (!playlistId) return res.status(400).json({ error: 'Missing playlist ID' });

      const ownCheck = await client.execute({
        sql: 'SELECT id FROM playlists WHERE id = ? AND user_id = ?',
        args: [playlistId, user.id],
      });
      if (ownCheck.rows.length === 0) return res.status(403).json({ error: 'Not authorized' });

      const isPublic = body.is_public ? 1 : 0;
      await client.execute({
        sql: 'UPDATE playlists SET is_public = ?, updated_at = ? WHERE id = ?',
        args: [isPublic, now(), playlistId],
      });

      return res.status(200).json({ ok: true, is_public: isPublic });
    }

    // --- SAVE A PUBLIC PLAYLIST TO MY LIBRARY ---
    if (action === 'save' && req.method === 'POST') {
      if (!user) return res.status(401).json({ error: 'Log in first' });
      const playlistId = parseInt((req.body || {}).id, 10);
      if (!playlistId) return res.status(400).json({ error: 'Missing playlist ID' });

      const playlistResult = await client.execute({
        sql: 'SELECT id, user_id, is_public FROM playlists WHERE id = ?',
        args: [playlistId],
      });
      if (playlistResult.rows.length === 0) return res.status(404).json({ error: 'Playlist not found' });

      const playlist = playlistResult.rows[0];
      if (Number(playlist.is_public) !== 1) {
        return res.status(403).json({ error: 'This playlist is private' });
      }
      if (Number(playlist.user_id) === user.id) {
        return res.status(400).json({ error: 'You already own this playlist' });
      }

      await client.execute({
        sql: 'INSERT OR IGNORE INTO playlist_saves (user_id, playlist_id, added_at) VALUES (?, ?, ?)',
        args: [user.id, playlistId, now()],
      });

      return res.status(200).json({ ok: true, saved: true });
    }

    // --- UNSAVE A PLAYLIST ---
    if (action === 'unsave' && req.method === 'POST') {
      if (!user) return res.status(401).json({ error: 'Log in first' });
      const playlistId = parseInt((req.body || {}).id, 10);
      if (!playlistId) return res.status(400).json({ error: 'Missing playlist ID' });

      await client.execute({
        sql: 'DELETE FROM playlist_saves WHERE user_id = ? AND playlist_id = ?',
        args: [user.id, playlistId],
      });

      return res.status(200).json({ ok: true, saved: false });
    }

    // --- TRACK SAVE STATUS FOR THE TRACK PAGE MODAL ---
    if (action === 'status' && req.method === 'GET') {
      if (!user) return res.status(200).json({ playlists: [] });

      const trackId = parseInt(req.query.track_id, 10);
      if (!trackId) return res.status(400).json({ error: 'Missing track_id' });

      const result = await client.execute({
        sql: `SELECT p.id, p.name, p.is_public, p.user_id,
                     u.username AS owner_username, u.display_name AS owner_display_name,
                     (SELECT pt.added_by FROM playlist_tracks pt
                      WHERE pt.playlist_id = p.id AND pt.track_id = ? LIMIT 1) AS added_by,
                     (SELECT au.username FROM playlist_tracks pt
                      JOIN users au ON au.id = pt.added_by
                      WHERE pt.playlist_id = p.id AND pt.track_id = ? LIMIT 1) AS added_by_username,
                     CASE WHEN EXISTS (
                       SELECT 1 FROM playlist_tracks pt WHERE pt.playlist_id = p.id AND pt.track_id = ?
                     ) THEN 1 ELSE 0 END AS has_track,
                     CASE WHEN p.user_id = ? THEN 1 ELSE 0 END AS is_owner
              FROM playlists p
              JOIN users u ON u.id = p.user_id
              WHERE p.user_id = ?
                 OR (p.is_public = 1 AND EXISTS (
                   SELECT 1 FROM playlist_saves ps WHERE ps.playlist_id = p.id AND ps.user_id = ?
                 ))
              ORDER BY p.created_at DESC`,
        args: [trackId, trackId, trackId, user.id, user.id, user.id],
      });

      const playlists = result.rows.map((row) => {
        const addedBy = row.added_by === null ? null : Number(row.added_by);
        return {
          ...row,
          added_by: addedBy,
          is_owner: Number(row.is_owner) === 1,
          has_track: Number(row.has_track) === 1,
          can_remove: Number(row.has_track) === 1 && addedBy === user.id,
        };
      });

      return res.status(200).json({ playlists });
    }

    // --- ADD / REMOVE A TRACK ---
    if (action === 'toggle' && req.method === 'POST') {
      if (!user) return res.status(401).json({ error: 'Log in first' });
      const body = req.body || {};
      const playlistId = parseInt(body.playlist_id, 10);
      const trackId = parseInt(body.track_id, 10);
      if (!playlistId || !trackId) return res.status(400).json({ error: 'Missing IDs' });

      const playlistResult = await client.execute({
        sql: `SELECT p.id, p.user_id, p.is_public,
                     EXISTS (
                       SELECT 1 FROM playlist_saves ps
                       WHERE ps.playlist_id = p.id AND ps.user_id = ?
                     ) AS is_saved
              FROM playlists p WHERE p.id = ?`,
        args: [user.id, playlistId],
      });
      if (playlistResult.rows.length === 0) {
        return res.status(404).json({ error: 'Playlist not found' });
      }

      const playlist = playlistResult.rows[0];
      const isOwner = Number(playlist.user_id) === user.id;
      const isSaved = Number(playlist.is_saved) === 1;
      if (!isOwner && !(Number(playlist.is_public) === 1 && isSaved)) {
        return res.status(403).json({ error: 'Save this playlist to add tracks' });
      }

      const trackResult = await client.execute({
        sql: 'SELECT id FROM tracks WHERE id = ?',
        args: [trackId],
      });
      if (trackResult.rows.length === 0) {
        return res.status(404).json({ error: 'Track not found' });
      }

      const existing = await client.execute({
        sql: `SELECT pt.id, pt.added_by, u.username AS added_by_username
              FROM playlist_tracks pt
              LEFT JOIN users u ON u.id = pt.added_by
              WHERE pt.playlist_id = ? AND pt.track_id = ?
              LIMIT 1`,
        args: [playlistId, trackId],
      });

      if (existing.rows.length > 0) {
        const entry = existing.rows[0];
        if (Number(entry.added_by) !== user.id) {
          return res.status(403).json({
            error: 'You can only remove tracks you added',
            added_by_username: entry.added_by_username || null,
          });
        }

        await client.execute({
          sql: 'DELETE FROM playlist_tracks WHERE id = ?',
          args: [entry.id],
        });
        await client.execute({
          sql: 'UPDATE playlists SET updated_at = ? WHERE id = ?',
          args: [now(), playlistId],
        });

        return res.status(200).json({ saved: false });
      }

      await client.execute({
        sql: 'INSERT INTO playlist_tracks (playlist_id, track_id, added_at, added_by) VALUES (?, ?, ?, ?)',
        args: [playlistId, trackId, now(), user.id],
      });
      await client.execute({
        sql: 'UPDATE playlists SET updated_at = ? WHERE id = ?',
        args: [now(), playlistId],
      });

      return res.status(200).json({ saved: true, added_by: user.id });
    }

    return res.status(400).json({ error: 'Unknown action' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
}

import { createVercelAdapter } from '../_adapter.js';
export const onRequest = createVercelAdapter(handler);
