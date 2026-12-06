import { createClient } from '@libsql/client/web';

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const threadId = url.searchParams.get('id');

  if (!threadId) return new Response('Missing ID', { status: 400 });

  const client = createClient({
    url: env.TURSO_DATABASE_URL,
    authToken: env.TURSO_AUTH_TOKEN,
  });

  try {
    const threadRes = await client.execute({
      sql: `SELECT t.title, t.body, t.score, u.username, u.display_name, c.name as category_name 
            FROM forum_threads t 
            JOIN users u ON u.id = t.user_id 
            JOIN forum_categories c ON c.id = t.category_id
            WHERE t.id = ?`,
      args: [threadId],
    });

    if (threadRes.rows.length === 0) return new Response('Thread not found', { status: 404 });

    const thread = threadRes.rows[0];
    const author = thread.display_name || thread.username;
    const imageUrl = 'https://ibb.co';

    // Fetch forum-thread.html directly from Cloudflare Pages static assets
    const htmlRes = await env.ASSETS.fetch(new URL('/forum-thread.html', request.url));
    let html = await htmlRes.text();

    const metaTags = `
      <meta name="theme-color" content="#ff9900" />
      <meta property="og:site_name" content="PhonkHub Forums" />
      <meta property="og:title" content="${thread.title}" />
      <meta property="og:description" content="Posted by ${author} in ${thread.category_name} • ${thread.score} upvotes" />
      <meta property="og:image" content="${imageUrl}" />
      <meta property="og:url" content="https://phonkhub.online{threadId}" />
      <meta property="og:type" content="article" />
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
