const { getRevalidateSecret } = require('../utils/security');

const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:3000';
const ALLOWED_TAGS = new Set([
  'settings',
  'branches',
  'rooms',
  'facilities',
  'packages',
  'galleries',
  'galleries-padang',
  'galleries-painan',
  'news',
  'news-padang',
  'news-painan',
]);

// Non-blocking (fire-and-forget) scoped tag revalidation with error logging
function revalidateFrontend(tags = ['settings']) {
  const rawList = Array.isArray(tags) ? tags : [tags];
  const uniqueTags = Array.from(new Set(rawList.filter((t) => typeof t === 'string' && ALLOWED_TAGS.has(t))));
  if (uniqueTags.length === 0) return Promise.resolve();

  fetch(`${FRONTEND_ORIGIN}/api/revalidate`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-revalidate-secret': getRevalidateSecret(),
    },
    body: JSON.stringify({ tags: uniqueTags }),
    signal: AbortSignal.timeout(2000),
  })
    .then((res) => {
      if (!res.ok) {
        console.warn(`Frontend revalidation returned HTTP ${res.status} for tags [${uniqueTags.join(', ')}]`);
      }
    })
    .catch((err) => {
      console.warn('Frontend revalidation skipped/failed:', err?.message || 'NETWORK_ERROR');
    });

  return Promise.resolve();
}

module.exports = { revalidateFrontend };
