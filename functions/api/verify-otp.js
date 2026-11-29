import { hmacHex, hasOtpConfiguration, isSameOrigin, jsonResponse, normalizeEmail, readJson, safeEqual, validEmail } from '../_shared/otp.js';

var OTP_LIFETIME_SECONDS = 300;
var MAX_ATTEMPTS = 5;

export async function onRequestPost({ request, env }) {
  if (!hasOtpConfiguration(env)) {
    return jsonResponse({ ok: false, message: 'Email verification is not configured on this site.' }, 503);
  }
  if (!isSameOrigin(request)) {
    return jsonResponse({ ok: false, message: 'Cross-site verification requests are not allowed.' }, 403);
  }
  var body = await readJson(request);
  var email = normalizeEmail(body && body.email);
  var code = body && typeof body.code === 'string' ? body.code.trim() : '';
  if (!validEmail(email) || !/^\d{6}$/.test(code)) {
    return jsonResponse({ ok: false, message: 'Enter a valid email address and 6-digit code.' }, 400);
  }

  try {
    var emailHash = await hmacHex(env.OTP_HMAC_SECRET, 'email:' + email);
    var challengeKey = 'ezra:otp:challenge:' + emailHash;
    var record = await env.OTP_STORE.get(challengeKey, 'json');
    if (!record || !Number(record.expiresAt)) {
      return jsonResponse({ ok: false, message: 'That code has expired. Request a new one.' }, 410);
    }
    if (Date.now() >= Number(record.expiresAt)) {
      await env.OTP_STORE.delete(challengeKey);
      return jsonResponse({ ok: false, message: 'That code has expired. Request a new one.' }, 410);
    }
    if (Number(record.attempts) >= MAX_ATTEMPTS) {
      await env.OTP_STORE.delete(challengeKey);
      return jsonResponse({ ok: false, message: 'Too many incorrect attempts. Request a new code.', retryAfter: 60 }, 429);
    }
    if (typeof record.salt !== 'string' || typeof record.codeHash !== 'string' ||
        !Number.isInteger(record.attempts) || record.attempts < 0) {
      await env.OTP_STORE.delete(challengeKey);
      return jsonResponse({ ok: false, message: 'That code has expired. Request a new one.' }, 410);
    }

    var submittedHash = await hmacHex(env.OTP_HMAC_SECRET, email + ':' + record.salt + ':' + code);
    if (!safeEqual(submittedHash, record.codeHash)) {
      record.attempts = Number(record.attempts) + 1;
      if (record.attempts >= MAX_ATTEMPTS) {
        await env.OTP_STORE.delete(challengeKey);
        return jsonResponse({ ok: false, message: 'Too many incorrect attempts. Request a new code.', retryAfter: 60 }, 429);
      }
      var remaining = Math.max(1, Math.ceil((Number(record.expiresAt) - Date.now()) / 1000));
      await env.OTP_STORE.put(challengeKey, JSON.stringify(record), { expirationTtl: Math.min(OTP_LIFETIME_SECONDS, remaining) });
      return jsonResponse({ ok: false, message: 'That code is invalid. Check it and try again.', attemptsRemaining: MAX_ATTEMPTS - record.attempts }, 400);
    }

    await env.OTP_STORE.delete(challengeKey);
    return jsonResponse({ ok: true, verifiedAt: Date.now() });
  } catch (error) {
    return jsonResponse({ ok: false, message: 'Verification is temporarily unavailable. Please retry shortly.' }, 503);
  }
}
