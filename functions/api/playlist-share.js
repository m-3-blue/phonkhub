import { createClient } from '@libsql/client/web';

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const id = parseInt(url.searchParams.get('id'), 10);

  if (!id) return new Response('Missing ID', { status: 400 });

  const client = createClient({
    url: env.TURSO_DATABASE_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });

  try {
    const result = await client.execute({
      sql: `SELECT p.name, p.is_public,
                   u.username, u.display_name,
                   (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count
            FROM playlists p
            JOIN users u ON u.id = p.user_id
            WHERE p.id = ?`,
      args: [id],
    });

    const htmlRes = await env.ASSETS.fetch(new URL('/playlist.html', request.url));
    let html = await htmlRes.text();

    const row = result.rows[0];
    const title = row && Number(row.is_public) === 1
      ? `${row.name} — PhonkHub playlist`
      : 'Playlist — PhonkHub';
    const description = row && Number(row.is_public) === 1
      ? `${row.track_count} track${Number(row.track_count) === 1 ? '' : 's'} by ${row.display_name || row.username} (@${row.username})`
      : 'A private PhonkHub playlist.';
    const imageUrl = 'https://i.ibb.co/qLQrcbPq/phonk-hub.png';
    const canonical = `https://phonkhub.online/playlist/${id}`;

    const metaTags = `
      <meta name="theme-color" content="#ff9900" />
      <meta property="og:site_name" content="PhonkHub" />
      <meta property="og:type" content="website" />
      <meta property="og:title" content="${escapeHtml(title)}" />
      <meta property="og:description" content="${escapeHtml(description)}" />
      <meta property="og:image" content="${imageUrl}" />
      <meta property="og:url" content="${canonical}" />
      <meta name="twitter:card" content="summary_large_image" />
    `;

    html = html.replace('</head>', `${metaTags}</head>`);

    return new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } catch (err) {
    console.error(err);
    return new Response('Server Error', { status: 500 });
  }
}
