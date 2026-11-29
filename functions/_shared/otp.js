export function jsonResponse(payload, status) {
  return new Response(JSON.stringify(payload), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export async function readJson(request) {
  try {
    var value = await request.json();
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (error) {
    return null;
  }
}

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export function isSameOrigin(request) {
  var origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (error) {
    return false;
  }
}

export function getOtpConfigurationError(env) {
  if (!env || !env.OTP_STORE || typeof env.OTP_STORE.get !== 'function' ||
      typeof env.OTP_STORE.put !== 'function' || typeof env.OTP_STORE.delete !== 'function') {
    return 'Missing Pages binding: OTP_STORE (KV namespace).';
  }
  if (typeof env.RESEND_API_KEY !== 'string' || !env.RESEND_API_KEY.trim()) {
    return 'Missing environment variable: RESEND_API_KEY.';
  }
  if (typeof env.OTP_FROM_EMAIL !== 'string' || !validEmail(env.OTP_FROM_EMAIL.trim())) {
    return 'Missing or invalid environment variable: OTP_FROM_EMAIL (use a verified Resend sender address).';
  }
  if (typeof env.OTP_HMAC_SECRET !== 'string' || env.OTP_HMAC_SECRET.length < 32) {
    return 'Missing or invalid environment variable: OTP_HMAC_SECRET (at least 32 characters).';
  }
  return '';
}

export function hasOtpConfiguration(env) {
  return getOtpConfigurationError(env) === '';
}

export async function hmacHex(secret, value) {
  var key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  var signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
  return Array.prototype.map.call(signature, function (byte) {
    return byte.toString(16).padStart(2, '0');
  }).join('');
}

export function secureRandomHex(byteLength) {
  var bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.prototype.map.call(bytes, function (byte) {
    return byte.toString(16).padStart(2, '0');
  }).join('');
}

export function secureOtp() {
  var value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return String(value[0] % 1000000).padStart(6, '0');
}

export function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  var difference = 0;
  for (var index = 0; index < left.length; index++) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export async function incrementWindow(kv, key, limit, seconds) {
  var current = Number(await kv.get(key)) || 0;
  if (current >= limit) return false;
  await kv.put(key, String(current + 1), { expirationTtl: seconds });
  return true;
}
