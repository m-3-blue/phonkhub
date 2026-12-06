// functions/_middleware.js
const BOT_REGEX = /(Discordbot|Twitterbot|facebookexternalhit|WhatsApp|TelegramBot|Slackbot|LinkedInBot|Pinterest|redditbot)/i;

async function serveHtml(env, origin, cleanPath) {
  const res = await env.ASSETS.fetch(new URL(cleanPath, origin));
  return new Response(res.body, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const ua = request.headers.get('user-agent') || '';
  const isBot = BOT_REGEX.test(ua);

  // 1. /track/:youtube_id
const trackMatch = path.match(/^\/track\/([^/]+)\/?$/);
  if (trackMatch) {
    if (isBot) {
      const shareUrl = new URL('/api/track-share', url.origin);
      shareUrl.searchParams.set('youtube_id', trackMatch[1]);
      return env.ASSETS.fetch(new Request(shareUrl, request));
    }
    return serveHtml(env, url.origin, '/track');
  }

  // 2. /@:username
  if (path.startsWith('/@')) {
    return serveHtml(env, url.origin, '/profile');
  }

  // 3. /forums/thread-:id
const threadMatch = path.match(/^\/forums\/thread-([^/]+)\/?$/);
  if (threadMatch) {
    if (isBot) {
      const shareUrl = new URL('/api/forum-share', url.origin);
      shareUrl.searchParams.set('id', threadMatch[1]);
      return env.ASSETS.fetch(new Request(shareUrl, request));
    }
    return serveHtml(env, url.origin, '/forum-thread');
  }

  // 4. /forums/new
  if (path === '/forums/new') {
    return serveHtml(env, url.origin, '/forum-new');
  }

  // 5. /forums/:slug
const categoryMatch = path.match(/^\/forums\/([^/]+)\/?$/);
  if (categoryMatch) {
    return serveHtml(env, url.origin, '/forum-category');
  }

  return context.next();
}
