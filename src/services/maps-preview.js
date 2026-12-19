const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { SHARP_MAX_INPUT_PIXELS, generateUploadFilename } = require('../utils/security');

const WIKI_USER_AGENT = 'HannahGroupWebsite/1.0 (https://www.hannahhotelsyariah.com)';
const MAX_HTML_BYTES = 1024 * 1024; // 1MB cap for HTML metadata scraping
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB cap for downloaded preview image

function isStandardHttpsPort(urlObj) {
  return !urlObj.port || urlObj.port === '443';
}

function isAllowedGoogleMapsHost(urlObj) {
  if (!urlObj || urlObj.protocol !== 'https:' || !isStandardHttpsPort(urlObj)) {
    return false;
  }
  const host = urlObj.hostname.toLowerCase();
  const pathname = urlObj.pathname || '/';
  if (host === 'maps.app.goo.gl') return true;
  if (host === 'goo.gl' && pathname.startsWith('/maps')) return true;
  if (host === 'maps.google.com' || host === 'maps.google.co.id') return true;
  if (
    (host === 'www.google.com' ||
      host === 'google.com' ||
      host === 'www.google.co.id' ||
      host === 'google.co.id') &&
    pathname.startsWith('/maps')
  ) {
    return true;
  }
  return false;
}

function isAllowedImageHost(urlObj) {
  if (!urlObj || urlObj.protocol !== 'https:' || !isStandardHttpsPort(urlObj)) {
    return false;
  }
  const host = urlObj.hostname.toLowerCase();
  return (
    host === 'upload.wikimedia.org' ||
    host === 'thumb.wikimedia.org' ||
    host === 'maps.google.com' ||
    host === 'maps.googleapis.com' ||
    host === 'places.googleapis.com' ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.gstatic.com')
  );
}

async function readStreamWithLimit(response, maxBytes) {
  const contentLength = Number(response.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return null;
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = Buffer.from(await response.arrayBuffer());
    return buf.length <= maxBytes ? buf : null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(Buffer.from(value));
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function resolveGoogleMapsUrl(inputUrl) {
  let currentUrl;
  try {
    currentUrl = new URL(inputUrl.trim());
  } catch {
    throw new Error('URL Google Maps tidak valid.');
  }

  if (!isAllowedGoogleMapsHost(currentUrl)) {
    throw new Error(
      'Link harus berasal dari Google Maps HTTPS (maps.app.goo.gl atau google.com/maps).'
    );
  }

  let response;
  for (let hop = 0; hop < 6; hop++) {
    response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) break;
      const nextUrl = new URL(loc, currentUrl);
      if (!isAllowedGoogleMapsHost(nextUrl)) {
        break;
      }
      currentUrl = nextUrl;
      continue;
    }
    break;
  }

  const finalUrl = currentUrl.toString();
  let html = '';
  try {
    if (response && response.ok) {
      const htmlBuf = await readStreamWithLimit(response, MAX_HTML_BYTES);
      if (htmlBuf) html = htmlBuf.toString('utf8');
    }
  } catch {}

  let placeName = '';
  const placeMatch = finalUrl.match(/\/maps\/place\/([^/@?]+)/i);
  if (placeMatch && placeMatch[1]) {
    try {
      placeName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    } catch {
      placeName = placeMatch[1].replace(/\+/g, ' ').trim();
    }
  } else {
    const qParam = currentUrl.searchParams.get('q') || currentUrl.searchParams.get('query');
    if (qParam && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(qParam.trim())) {
      placeName = qParam.trim();
    }
  }

  let coords = null;
  const coord3d = finalUrl.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  const coordAt = finalUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (coord3d) {
    coords = { lat: Number(coord3d[1]), lng: Number(coord3d[2]) };
  } else if (coordAt) {
    coords = { lat: Number(coordAt[1]), lng: Number(coordAt[2]) };
  }

  let ogImageUrl = '';
  if (html) {
    const m =
      html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
      html.match(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
    if (m && m[1]) {
      ogImageUrl = decodeHtmlEntities(m[1]);
    }
  }

  return { finalUrl, placeName, coords, ogImageUrl };
}

function isBadImageFilename(urlOrTitle) {
  const lower = String(urlOrTitle || '').toLowerCase();
  if (/\.svg(\?|$)|\.gif(\?|$)|\.pdf(\?|$)|\.tif(\?|$)/i.test(lower)) return true;
  const badWords = [
    'amh-', '_map', 'maps_of', 'locator', 'blank', 'flag_of',
    'coat_of_arms', 'lambang', 'logo', 'icon', 'diagram',
    'peta_', 'peta-', 'map_of',
  ];
  return badWords.some((w) => lower.includes(w));
}

function significantTokens(text) {
  const stopwords = new Set([
    'di', 'ke', 'dari', 'dan', 'yang', 'kota', 'kabupaten', 'kab',
    'provinsi', 'sumatera', 'barat', 'sumbar', 'padang', 'painan',
    'pesisir', 'selatan', 'indonesia', 'wisata', 'objek', 'kawasan',
    'taman', 'jalan', 'jl',
  ]);
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopwords.has(t));
}

function titleMatchesQuery(query, candidateTitle) {
  const qTokens = significantTokens(query);
  if (qTokens.length === 0) return false;
  const candLower = String(candidateTitle || '').toLowerCase();
  let matched = 0;
  for (const tok of qTokens) {
    if (candLower.includes(tok)) matched += 1;
  }
  const required = qTokens.length === 1 ? 1 : Math.ceil(qTokens.length * 0.6);
  return matched >= required;
}

async function fetchGooglePlacesPhoto(placeName, coords, apiKey) {
  if (!apiKey || !placeName) return null;
  try {
    const body = { textQuery: placeName, languageCode: 'id' };
    if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
      body.locationBias = {
        circle: {
          center: { latitude: coords.lat, longitude: coords.lng },
          radius: 5000.0,
        },
      };
    }

    const searchRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.displayName,places.photos',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!searchRes.ok) return null;
    const searchData = await searchRes.json();
    const firstPlace = searchData?.places?.[0];
    const firstPhotoName = firstPlace?.photos?.[0]?.name;
    if (!firstPhotoName || !/^places\/[a-zA-Z0-9_-]+\/photos\/[a-zA-Z0-9_-]+$/.test(firstPhotoName)) {
      return null;
    }

    // Pass API key via header rather than query string and follow redirects manually with allowlist validation
    const mediaUrl = `https://places.googleapis.com/v1/${firstPhotoName}/media?maxWidthPx=900`;
    const buf = await downloadSafeImage(mediaUrl, { 'X-Goog-Api-Key': apiKey });
    if (!buf) return null;
    return {
      buffer: buf,
      source: 'google_places',
      sourceLabel: 'Foto asli dari Google Maps',
      placeName: firstPlace?.displayName?.text || placeName,
    };
  } catch {
    return null;
  }
}

async function fetchWikimediaPhoto(query) {
  if (!query || query.trim().length < 3) return null;
  const headers = { 'User-Agent': WIKI_USER_AGENT };

  for (const lang of ['id', 'en']) {
    try {
      const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        query
      )}&gsrlimit=5&prop=pageimages&pithumbsize=900&format=json&origin=*`;
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(7000) });
      if (!res.ok) continue;
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {}).sort(
        (a, b) => (a.index || 99) - (b.index || 99)
      );
      for (const page of pages) {
        const thumb = page?.thumbnail?.source;
        if (!thumb || isBadImageFilename(thumb)) continue;
        if (!titleMatchesQuery(query, page.title)) continue;
        const imgBuf = await downloadSafeImage(thumb, headers);
        if (imgBuf) {
          return {
            buffer: imgBuf,
            source: 'wikimedia',
            sourceLabel: 'Foto destinasi otomatis (Wikipedia)',
          };
        }
      }
    } catch {}
  }

  try {
    const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
      query
    )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=900&format=json&origin=*`;
    const res = await fetch(commonsUrl, { headers, signal: AbortSignal.timeout(7000) });
    if (res.ok) {
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {}).sort(
        (a, b) => (a.index || 99) - (b.index || 99)
      );
      for (const page of pages) {
        const info = page?.imageinfo?.[0];
        const imgUrl = info?.thumburl || info?.url;
        if (!imgUrl || !/^image\/(jpeg|png|webp)$/i.test(info?.mime || '')) continue;
        if (isBadImageFilename(page.title) || isBadImageFilename(imgUrl)) continue;
        if (!titleMatchesQuery(query, page.title)) continue;
        const imgBuf = await downloadSafeImage(imgUrl, headers);
        if (imgBuf) {
          return {
            buffer: imgBuf,
            source: 'wikimedia',
            sourceLabel: 'Foto destinasi otomatis (Wikimedia)',
          };
        }
      }
    }
  } catch {}

  return null;
}

// Manually validate every redirect hop against the image host allowlist (prevents blind SSRF)
// and enforce streaming size cap before buffering in memory
async function downloadSafeImage(urlString, headers = {}) {
  let currentUrl;
  try {
    currentUrl = new URL(urlString);
  } catch {
    return null;
  }
  if (!isAllowedImageHost(currentUrl)) return null;

  try {
    let res = null;
    for (let hop = 0; hop < 5; hop++) {
      // Only send sensitive headers (like X-Goog-Api-Key) on the initial hop
      const hopHeaders = hop === 0 ? headers : { 'User-Agent': WIKI_USER_AGENT };
      res = await fetch(currentUrl.toString(), {
        headers: hopHeaders,
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return null;
        const nextUrl = new URL(loc, currentUrl);
        if (!isAllowedImageHost(nextUrl)) return null;
        currentUrl = nextUrl;
        continue;
      }
      break;
    }

    if (!res || !res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) return null;

    const buf = await readStreamWithLimit(res, MAX_IMAGE_BYTES);
    if (!buf || buf.length < 1024) return null;
    return buf;
  } catch {
    return null;
  }
}

async function saveAttractionWebp(buffer, location) {
  const uploadDir = path.join(__dirname, '../../public/uploads/attractions');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  const filename = generateUploadFilename(`attraction-${location}`, 'webp');
  const filepath = path.join(uploadDir, filename);

  await sharp(buffer, { limitInputPixels: SHARP_MAX_INPUT_PIXELS })
    .rotate()
    .resize(600, 600, { fit: 'cover', position: 'centre' })
    .webp({ quality: 82 })
    .toFile(filepath);

  return `/uploads/attractions/${filename}`;
}

async function fetchMapsPreview({ mapsUrl, fallbackName = '', location = 'painan' }) {
  const resolved = await resolveGoogleMapsUrl(mapsUrl);
  const queryName = resolved.placeName || String(fallbackName || '').trim();
  const apiKey = (process.env.GOOGLE_MAPS_API_KEY || '').trim();

  let result = null;
  if (apiKey && queryName) {
    result = await fetchGooglePlacesPhoto(queryName, resolved.coords, apiKey);
  }

  if (!result && queryName) {
    result = await fetchWikimediaPhoto(queryName);
  }

  if (!result && resolved.ogImageUrl) {
    const mapBuf = await downloadSafeImage(resolved.ogImageUrl);
    if (mapBuf) {
      result = {
        buffer: mapBuf,
        source: 'maps_static',
        sourceLabel: 'Pratinjau peta Google Maps (bisa diganti foto manual)',
      };
    }
  }

  if (!result) {
    return {
      imageUrl: '',
      placeName: resolved.placeName || '',
      source: 'none',
      sourceLabel: 'Foto otomatis belum tersedia untuk lokasi ini — silakan unggah foto manual.',
    };
  }

  const imageUrl = await saveAttractionWebp(result.buffer, location);
  return {
    imageUrl,
    placeName: result.placeName || resolved.placeName || '',
    source: result.source,
    sourceLabel: result.sourceLabel,
  };
}

module.exports = {
  fetchMapsPreview,
  isAllowedGoogleMapsHost,
};
