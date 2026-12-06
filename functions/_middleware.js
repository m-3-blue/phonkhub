// functions/_middleware.js
const BOT_REGEX = /(Discordbot|Twitterbot|facebookexternalhit|WhatsApp|TelegramBot|Slackbot|LinkedInBot|Pinterest|redditbot)/i;

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const ua = request.headers.get('user-agent') || '';
  const isBot = BOT_REGEX.test(ua);

  // 1. /track/:youtube_id
  const trackMatch = path.match(/^\/track\/([^/]+)$/);
  if (trackMatch) {
    if (isBot) {
      const shareUrl = new URL('/api/track-share', url.origin);
      shareUrl.searchParams.set('youtube_id', trackMatch[1]);
      return env.ASSETS.fetch(new Request(shareUrl, request));
    }
    return env.ASSETS.fetch(new URL('/track.html', url.origin));
  }

  // 2. /@:username
  if (path.startsWith('/@')) {
    return env.ASSETS.fetch(new URL('/profile.html', url.origin));
  }

  // 3. /forums/thread-:id
  const threadMatch = path.match(/^\/forums\/thread-([^/]+)$/);
  if (threadMatch) {
    if (isBot) {
      const shareUrl = new URL('/api/forum-share', url.origin);
      shareUrl.searchParams.set('id', threadMatch[1]);
      return env.ASSETS.fetch(new Request(shareUrl, request));
    }
    return env.ASSETS.fetch(new URL('/forum-thread.html', url.origin));
  }

  // 4. /forums/:slug (ignore /forums/new so forum-new.html loads normally)
  const categoryMatch = path.match(/^\/forums\/([^/]+)$/);
  if (categoryMatch && categoryMatch[1] !== 'new') {
    return env.ASSETS.fetch(new URL('/forum-category.html', url.origin));
  }

  return context.next();
}
