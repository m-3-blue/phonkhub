import { createClient } from '@libsql/client/web';

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const youtubeId = url.searchParams.get('youtube_id');

  if (!youtubeId) return new Response('Missing ID', { status: 400 });

  const client = createClient({
    url: env.TURSO_DATABASE_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });

  try {
    const trackRes = await client.execute({
      sql: `SELECT t.title, t.artist, t.position, COALESCE((SELECT SUM(value) FROM votes WHERE track_id = t.id), 0) AS score 
            FROM tracks t WHERE t.youtube_id = ?`,
      args: [youtubeId],
    });

    if (trackRes.rows.length === 0) return new Response('Track not found', { status: 404 });

    const track = trackRes.rows[0];
    const imageUrl = `https://ytimg.com{youtubeId}/maxresdefault.jpg`;

    // Fetch track.html directly from Cloudflare Pages static assets
    const htmlRes = await env.ASSETS.fetch(new URL('/track.html', request.url));
    let html = await htmlRes.text();

    const metaTags = `
      <meta name="theme-color" content="#ff9900" />
      <meta property="og:site_name" content="PhonkHub" />
      <meta property="og:title" content="${track.title}" />
      <meta property="og:description" content="by ${track.artist} • ${track.score} upvotes • Ranked #${track.position}" />
      <meta property="og:image" content="${imageUrl}" />
      <meta property="og:type" content="video.other" />
      <meta property="og:video:url" content="https://youtube.com{youtubeId}" />
      <meta property="og:video:secure_url" content="https://youtube.com{youtubeId}" />
      <meta property="og:video:type" content="text/html" />
      <meta property="og:video:width" content="1280" />
      <meta property="og:video:height" content="720" />
      <meta property="og:url" content="https://phonkhub.online{youtubeId}" />
    `;

    html = html.replace('</head>', `${metaTags}</head>`);

    return new Response(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } catch (err) {
    return new Response('Server Error', { status: 500 });
  }
}
