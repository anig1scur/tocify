// models.aeriszhu.com — serves the PaddleOCR model packages Tocify's OCR page runs in the browser.
//
// Each file is copied from Baidu's official bucket into R2 the first time someone asks for it,
// then served from R2 and Cloudflare's edge cache. Baidu's bucket sends no CORS headers, so
// browsers can't read it directly; this worker adds them. Only the files listed below are served.

const UPSTREAM = 'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/';

const FILES = new Set([
  ...['tiny', 'small', 'medium'].flatMap((size) => [
    `PP-OCRv6_${size}_det_onnx_infer.tar`,
    `PP-OCRv6_${size}_rec_onnx_infer.tar`,
  ]),
  'korean_PP-OCRv5_mobile_rec_onnx_infer.tar',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Timing-Allow-Origin': '*',
};

// File names carry the model version, so a file never changes once published.
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

function textResponse(status, text) {
  return new Response(text, {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function objectResponse(object, method) {
  const headers = new Headers(CORS_HEADERS);
  object.writeHttpMetadata(headers);
  headers.set('Content-Type', 'application/x-tar');
  headers.set('Cache-Control', CACHE_CONTROL);
  headers.set('Content-Length', String(object.size));
  headers.set('ETag', object.httpEtag);
  return new Response(method === 'HEAD' ? null : object.body, { headers });
}

async function copyFromUpstream(env, fileName) {
  const upstream = await fetch(`${UPSTREAM}${fileName}`, { cf: { cacheTtl: 0 } });
  if (!upstream.ok || !upstream.body) {
    return { status: upstream.status === 404 ? 404 : 502 };
  }

  const length = Number(upstream.headers.get('content-length'));
  const httpMetadata = { contentType: 'application/x-tar', cacheControl: CACHE_CONTROL };
  if (Number.isFinite(length) && length > 0) {
    // Stream straight into R2 without holding the whole file in memory.
    const { readable, writable } = new FixedLengthStream(length);
    const piping = upstream.body.pipeTo(writable);
    await Promise.all([env.MODELS.put(`paddleocr/${fileName}`, readable, { httpMetadata }), piping]);
  } else {
    await env.MODELS.put(`paddleocr/${fileName}`, await upstream.arrayBuffer(), { httpMetadata });
  }
  return { status: 200 };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return textResponse(405, 'Method not allowed');
    }

    const match = url.pathname.match(/^\/paddleocr\/([^/]+)$/);
    if (!match || !FILES.has(match[1])) {
      return textResponse(404, 'Not found. This address serves PaddleOCR models for https://pdf.aeriszhu.com/ocr');
    }
    const fileName = match[1];
    const key = `paddleocr/${fileName}`;

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    if (request.method === 'GET') {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }

    let object = await env.MODELS.get(key);
    if (!object) {
      const copied = await copyFromUpstream(env, fileName);
      if (copied.status !== 200) {
        return textResponse(copied.status, `Could not fetch ${fileName} from the official source.`);
      }
      object = await env.MODELS.get(key);
      if (!object) return textResponse(502, `Could not store ${fileName}.`);
    }

    if (request.method === 'HEAD') return objectResponse(object, 'HEAD');

    const response = objectResponse(object, 'GET');
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },
};
