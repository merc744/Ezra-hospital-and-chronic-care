import {
  getOtpConfigurationError,
  hmacHex,
  incrementWindow,
  isSameOrigin,
  jsonResponse,
  normalizeEmail,
  readJson,
  secureOtp,
  secureRandomHex,
  validEmail
} from '../_shared/otp.js';

var OTP_LIFETIME_SECONDS = 300;
var RESEND_DELAY_SECONDS = 60;

export async function onRequestPost(context) {
  var request = context.request;
  var env = context.env || {};

  var configurationError = getOtpConfigurationError(env);
  if (configurationError) {
    return jsonResponse({ ok: false, code: 'OTP_CONFIG_MISSING', message: configurationError }, 503);
  }
  if (!isSameOrigin(request)) {
    return jsonResponse({ ok: false, code: 'CROSS_SITE_REQUEST', message: 'Cross-site verification requests are not allowed.' }, 403);
  }
  var body = await readJson(request);
  var email = normalizeEmail(body && body.email);
  if (!validEmail(email)) return jsonResponse({ ok: false, code: 'INVALID_EMAIL', message: 'Enter a valid email address.' }, 400);

  var emailHash;
  var challengeKey;
  var cooldownKey;
  try {
    emailHash = await hmacHex(env.OTP_HMAC_SECRET, 'email:' + email);
    challengeKey = 'ezra:otp:challenge:' + emailHash;
    cooldownKey = 'ezra:otp:cooldown:' + emailHash;

    var cooldown = await env.OTP_STORE.get(cooldownKey, 'json');
    var waitSeconds = cooldown && Number(cooldown.expiresAt)
      ? Math.ceil((cooldown.expiresAt - Date.now()) / 1000) : 0;
    if (waitSeconds > 0) {
      return jsonResponse({ ok: false, code: 'OTP_COOLDOWN', message: 'Please wait before requesting another verification code.', retryAfter: waitSeconds }, 429);
    }

    var emailWindowKey = 'ezra:otp:send-email:' + emailHash;
    if (!await incrementWindow(env.OTP_STORE, emailWindowKey, 5, 3600)) {
      return jsonResponse({ ok: false, code: 'EMAIL_RATE_LIMIT', message: 'Too many codes requested for this email. Try again in an hour.', retryAfter: 3600 }, 429);
    }
    var ipAddress = request.headers.get('CF-Connecting-IP');
    if (ipAddress) {
      var ipHash = await hmacHex(env.OTP_HMAC_SECRET, 'ip:' + ipAddress);
      if (!await incrementWindow(env.OTP_STORE, 'ezra:otp:send-ip:' + ipHash, 10, 3600)) {
        return jsonResponse({ ok: false, code: 'IP_RATE_LIMIT', message: 'Too many verification requests. Try again later.', retryAfter: 3600 }, 429);
      }
    }

    var code = secureOtp();
    var salt = secureRandomHex(16);
    var expiresAt = Date.now() + OTP_LIFETIME_SECONDS * 1000;
    var codeHash = await hmacHex(env.OTP_HMAC_SECRET, email + ':' + salt + ':' + code);
    await env.OTP_STORE.put(challengeKey, JSON.stringify({
      salt: salt,
      codeHash: codeHash,
      expiresAt: expiresAt,
      attempts: 0
    }), { expirationTtl: OTP_LIFETIME_SECONDS });
    await env.OTP_STORE.put(cooldownKey, JSON.stringify({
      expiresAt: Date.now() + RESEND_DELAY_SECONDS * 1000
    }), { expirationTtl: RESEND_DELAY_SECONDS });

    var emailResponse;
    try {
      emailResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + env.RESEND_API_KEY,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: env.OTP_FROM_EMAIL.trim(),
          to: [email],
          subject: 'Your Ezra verification code',
          text: 'Your Ezra verification code is ' + code + '. It expires in 5 minutes. If you did not request this code, you can ignore this email.'
        })
      });
    } catch (error) {
      await Promise.all([
        env.OTP_STORE.delete(challengeKey).catch(function () {}),
        env.OTP_STORE.delete(cooldownKey).catch(function () {})
      ]);
      return jsonResponse({ ok: false, code: 'RESEND_NETWORK_ERROR', message: 'Resend could not be reached. Check network access and retry.', resendError: String(error && error.message || 'Network request failed') }, 502);
    }

    if (!emailResponse.ok) {
      await Promise.all([
        env.OTP_STORE.delete(challengeKey).catch(function () {}),
        env.OTP_STORE.delete(cooldownKey).catch(function () {})
      ]);
      var resendBody = await emailResponse.text().catch(function () { return ''; });
      var resendDetail = resendBody.slice(0, 500);
      return jsonResponse({
        ok: false,
        code: 'RESEND_SEND_FAILED',
        message: 'Resend rejected the verification email. Check OTP_FROM_EMAIL sender/domain verification and the Cloudflare Pages logs.',
        resendStatus: emailResponse.status,
        resendError: resendDetail || 'No response body from Resend.'
      }, 502);
    }

    return jsonResponse({ ok: true, expiresIn: OTP_LIFETIME_SECONDS, retryAfter: RESEND_DELAY_SECONDS });
  } catch (error) {
    return jsonResponse({ ok: false, code: 'OTP_STORAGE_ERROR', message: 'OTP storage is temporarily unavailable. Check the OTP_STORE KV binding and retry.', storageError: String(error && error.message || 'Unknown KV/storage error') }, 503);
  }
}
