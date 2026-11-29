# Cloudflare Pages setup

Ezra is a static site with two Cloudflare Pages Functions for email verification. No build command or frontend framework is required.

## Create the Pages project

1. Connect this repository to Cloudflare Pages and deploy the `main` branch.
2. Set the project root and build output directory to the repository root. Leave the build command empty.
3. Keep the `functions/` directory at the repository root so Pages exposes `/api/send-otp` and `/api/verify-otp`.

## Configure OTP services

1. The repository's `wrangler.jsonc` binds the existing Cloudflare KV namespace as `OTP_STORE`. Make sure this binding is configured for Production and Preview environments in the Pages project settings.
2. Add these Production environment values in the Pages project settings:
   - Secret `RESEND_API_KEY`: an API key from Resend.
   - Secret `OTP_HMAC_SECRET`: a randomly generated secret with at least 32 characters.
   - Variable `OTP_FROM_EMAIL`: a verified sender email address in Resend, such as `verify@your-domain.com`.
3. Redeploy after configuring bindings and variables. Do not put secret values in JavaScript, HTML, this file, or Git.

The API stores an HMAC of each code in KV for five minutes, permits at most five verification attempts, and rate-limits code requests. Resend receives the destination email and the message containing the one-time code. Health entries remain in each visitor's browser and are not sent to these services. This static app stores account records and the verified-session flag locally; it does not provide server-managed accounts, and someone with browser developer access can alter that local sign-in gate.

## Local use

Opening `index.html` directly with `file://` does not provide the OTP API. The app intentionally blocks sign-in until the Pages Functions are available; it does not use a fixed or demo verification code.
