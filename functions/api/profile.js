import { createClient } from '@libsql/client/web';
import { containsDisallowedLanguage, DISALLOWED_LANGUAGE_ERROR, DISALLOWED_LANGUAGE_CODE } from '../_moderation.js';

const SESSION_COOKIE = 'ph_session';
const MAX_BIO = 200;
const MAX_DISPLAY_NAME = 40;
const DEFAULT_ACCENT = '#ff9900';
const VALID_PLATFORMS = ['discord', 'youtube', 'soundcloud', 'twitter', 'instagram', 'spotify'];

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

function isValidAccent(hex) {
  if (typeof hex !== 'string') return false;
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  var r = parseInt(hex.substr(1, 2), 16);
  var g = parseInt(hex.substr(3, 2), 16);
  var b = parseInt(hex.substr(5, 2), 16);
  var max = Math.max(r, g, b);
  var min = Math.min(r, g, b);
  var saturation = max === 0 ? 0 : (max - min) / max;
  return saturation >= 0.25;
}

async function getCurrentUser(client, req) {
  const token = getSessionToken(req);
  if (!token) return null;

  const result = await client.execute({
    sql: `SELECT u.id, u.username, u.display_name, u.bio, u.socials, u.accent_color, u.created_at, u.is_admin, u.is_booster, u.avatar_url, u.banner_url
          FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token = ? AND s.expires_at > ?`,
    args: [token, now()],
  });

  if (result.rows.length === 0) return null;

  let socials = {};
  if (result.rows[0].socials) {
    try { socials = JSON.parse(result.rows[0].socials); } catch (e) {}
  }

  return {
    id: result.rows[0].id,
    username: result.rows[0].username,
    display_name: result.rows[0].display_name || result.rows[0].username,
    bio: result.rows[0].bio || '',
    socials: socials,
    accent_color: result.rows[0].accent_color || DEFAULT_ACCENT,
    created_at: result.rows[0].created_at,
    is_admin: result.rows[0].is_admin || 0,
    is_booster: result.rows[0].is_booster || 0,
    avatar_url: result.rows[0].avatar_url || null,
    banner_url: result.rows[0].banner_url || null
  };
}

async function handler(req, res) {
  // 1. BULLETPROOF CORS SETUP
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

  // 2. Handle preflight
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const client = getClient();

  try {
    if (req.method === 'GET') {
      const sessionUser = await getCurrentUser(client, req);

      const targetId = req.query.id;
      const targetUsername = req.query.username;

      let targetUser = sessionUser;

      if (targetId || targetUsername) {
        let result;
        if (targetId) {
          result = await client.execute({ sql: 'SELECT * FROM users WHERE id = ?', args: [targetId] });
        } else if (targetUsername) {
          result = await client.execute({ sql: 'SELECT * FROM users WHERE username = ?', args: [targetUsername] });
        }

        if (result.rows.length === 0) {
          return res.status(404).json({ error: 'User not found' });
        }

        const row = result.rows[0];
        let socials = {};
        if (row.socials) { try { socials = JSON.parse(row.socials); } catch (e) {} }

        targetUser = {
          id: row.id,
          username: row.username,
          display_name: row.display_name || row.username,
          bio: row.bio || '',
          socials: socials,
          accent_color: row.accent_color || DEFAULT_ACCENT,
          created_at: row.created_at,
          is_admin: row.is_admin || 0,
          is_booster: row.is_booster || 0,
          avatar_url: row.avatar_url || null,
          banner_url: row.banner_url || null
        };
      }

      if (!targetUser) {
        return res.status(401).json({ error: 'Log in first' });
      }

      const followersRes = await client.execute({
        sql: `SELECT u.id, u.username, u.display_name, u.accent_color 
              FROM follows f JOIN users u ON u.id = f.follower_id 
              WHERE f.following_id = ?`,
        args: [targetUser.id]
      });

      const followingRes = await client.execute({
        sql: `SELECT u.id, u.username, u.display_name, u.accent_color 
              FROM follows f JOIN users u ON u.id = f.following_id 
              WHERE f.follower_id = ?`,
        args: [targetUser.id]
      });

      const commentsCountRes = await client.execute({
        sql: 'SELECT COUNT(*) as count FROM comments WHERE user_id = ?',
        args: [targetUser.id]
      });

      const votesCountRes = await client.execute({
        sql: 'SELECT COUNT(*) as count FROM votes WHERE user_id = ?',
        args: [targetUser.id]
      });

      const recentCommentsRes = await client.execute({
        sql: `SELECT c.id, c.body, c.created_at, t.title as track_title, t.youtube_id
              FROM comments c JOIN tracks t ON t.id = c.track_id
              WHERE c.user_id = ?
              ORDER BY c.created_at DESC LIMIT 5`,
        args: [targetUser.id]
      });

      const recentVotesRes = await client.execute({
        sql: `SELECT v.value, v.created_at, t.title as track_title, t.youtube_id
              FROM votes v JOIN tracks t ON t.id = v.track_id
              WHERE v.user_id = ?
              ORDER BY v.created_at DESC LIMIT 5`,
        args: [targetUser.id]
      });

      // --- FETCH FORUM ACTIVITY FOR APP ---
      const userThreads = await client.execute({
        sql: `SELECT t.id, t.title, t.created_at, c.name AS category_name 
              FROM forum_threads t 
              JOIN forum_categories c ON c.id = t.category_id 
              WHERE t.user_id = ? ORDER BY t.created_at DESC LIMIT 10`,
        args: [targetUser.id],
      });

      const userReplies = await client.execute({
        sql: `SELECT r.id, r.body, r.created_at, t.id AS thread_id, t.title AS thread_title 
              FROM forum_replies r 
              JOIN forum_threads t ON t.id = r.thread_id 
              WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 10`,
        args: [targetUser.id],
      });

      return res.status(200).json({
        profile: {
          id: targetUser.id,
          username: targetUser.username,
          display_name: targetUser.display_name,
          bio: targetUser.bio,
          socials: targetUser.socials,
          accent_color: targetUser.accent_color,
          created_at: targetUser.created_at,
          is_admin: targetUser.is_admin,
          is_booster: targetUser.is_booster,
          avatar_url: targetUser.avatar_url,
          banner_url: targetUser.banner_url,
          stats: {
            followers: followersRes.rows.length,
            following: followingRes.rows.length,
            comments: commentsCountRes.rows[0].count,
            votes: votesCountRes.rows[0].count
          },
          followers_list: followersRes.rows,
          following_list: followingRes.rows,
          recent_comments: recentCommentsRes.rows,
          recent_votes: recentVotesRes.rows,
          threads: userThreads.rows,
          forumReplies: userReplies.rows
        },
        is_own_profile: sessionUser ? sessionUser.id === targetUser.id : false
      });
    }

    if (req.method === 'POST') {
      const user = await getCurrentUser(client, req);
      if (!user) return res.status(401).json({ error: 'Log in first' });

      const { display_name, bio, socials, accent_color } = req.body || {};

      let finalDisplayName = user.display_name;
      if (typeof display_name === 'string' && display_name.trim()) {
        finalDisplayName = display_name.trim().slice(0, MAX_DISPLAY_NAME);
      }

      let finalBio = '';
      if (typeof bio === 'string') {
        finalBio = bio.trim().slice(0, MAX_BIO);
      }

      let finalSocials = {};
      if (socials && typeof socials === 'object' && !Array.isArray(socials)) {
        for (const platform of VALID_PLATFORMS) {
          if (typeof socials[platform] === 'string' && socials[platform].trim()) {
            let link = socials[platform].trim().slice(0, 120);
            const looksLikeUrl = link.includes('/') || /\.(com|gg|to|me|co|io|org|net|link)(\/|$)/i.test(link);
            if (looksLikeUrl && !link.startsWith('http://') && !link.startsWith('https://')) {
              link = 'https://' + link;
            }
            finalSocials[platform] = link;
          }
        }
      }

      if (containsDisallowedLanguage(finalDisplayName, finalBio, finalSocials)) {
        return res.status(400).json({ error: DISALLOWED_LANGUAGE_ERROR, code: DISALLOWED_LANGUAGE_CODE });
      }

      let finalAccent = DEFAULT_ACCENT;
      if (typeof accent_color === 'string' && isValidAccent(accent_color)) {
        finalAccent = accent_color.toLowerCase();
      }

      await client.execute({
        sql: 'UPDATE users SET display_name = ?, bio = ?, socials = ?, accent_color = ? WHERE id = ?',
        args: [finalDisplayName, finalBio, JSON.stringify(finalSocials), finalAccent, user.id],
      });

      return res.status(200).json({
        ok: true,
        profile: {
          display_name: finalDisplayName,
          bio: finalBio,
          socials: finalSocials,
          accent_color: finalAccent,
        },
      });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
}

import { createVercelAdapter } from '../_adapter.js';
export const onRequest = createVercelAdapter(handler);
