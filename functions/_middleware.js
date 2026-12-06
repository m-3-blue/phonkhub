// functions/_middleware.js
const BOT_REGEX = /(Discordbot|Twitterbot|facebookexternalhit|WhatsApp|TelegramBot|Slackbot|LinkedInBot|Pinterest|redditbot)/i;

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const ua = request.headers.get('user-agent') || '';

  if (BOT_REGEX.test(ua)) {
    // Match /track/:youtube_id
    const trackMatch = url.pathname.match(/^\/track\/([^/]+)$/);
    if (trackMatch) {
      const shareUrl = new URL('/api/track-share', url.origin);
      shareUrl.searchParams.set('youtube_id', trackMatch[1]);
      return context.env.ASSETS.fetch(new Request(shareUrl, request));
    }

    // Match /forums/thread-:id
    const threadMatch = url.pathname.match(/^\/forums\/thread-([^/]+)$/);
    if (threadMatch) {
      const shareUrl = new URL('/api/forum-share', url.origin);
      shareUrl.searchParams.set('id', threadMatch[1]);
      return context.env.ASSETS.fetch(new Request(shareUrl, request));
    }
  }

  return context.next();
}
