// functions/_middleware.js
const BOT_REGEX = /(Discordbot|Twitterbot|facebookexternalhit|WhatsApp|TelegramBot|Slackbot|LinkedInBot|Pinterest|redditbot)/i;

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const ua = request.headers.get('user-agent') || '';

  // 1. Handle Social/Discord Bot Embeds
  if (BOT_REGEX.test(ua)) {
    const trackMatch = url.pathname.match(/^\/track\/([^/]+)$/);
    if (trackMatch) {
      const shareUrl = new URL('/api/track-share', url.origin);
      shareUrl.searchParams.set('youtube_id', trackMatch[1]);
      return env.ASSETS.fetch(new Request(shareUrl, request));
    }

    const threadMatch = url.pathname.match(/^\/forums\/thread-([^/]+)$/);
    if (threadMatch) {
      const shareUrl = new URL('/api/forum-share', url.origin);
      shareUrl.searchParams.set('id', threadMatch[1]);
      return env.ASSETS.fetch(new Request(shareUrl, request));
    }
  }

  // 2. Rewrite /@username -> /profile.html (without redirect loop)
  if (url.pathname.startsWith('/@')) {
    return env.ASSETS.fetch(new URL('/profile.html', url.origin));
  }

  // 3. Rewrite /forums/thread-:id -> /forum-thread.html (without redirect loop)
  if (/^\/forums\/thread-[^/]+$/.test(url.pathname)) {
    return env.ASSETS.fetch(new URL('/forum-thread.html', url.origin));
  }

  return context.next();
}
