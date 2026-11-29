# Cloudflare Pages setup

Ezra is a static site with two Cloudflare Pages Functions for email verification. No build command or frontend framework is required.

## Create the Pages project

1. Connect this repository to Cloudflare Pages and deploy the `main` branch.
2. Set the Pages build output directory to `.` for direct uploads. The repository root already contains `index.html` and `functions/`.
3. Keep `functions/` at the repository root so Pages exposes `/api/send-otp` and `/api/verify-otp`.
4. The upload directory `.` must not be wrapped in another static build directory.

## Configure OTP services

The repository's `wrangler.jsonc` contains:

- Pages output: `pages_build_output_dir = "."`
- KV binding: `OTP_STORE`
- KV namespace ID: `a6f4c9edeac04763a6a96f1e1dfef016`

In Cloudflare Pages, also verify the binding under **Settings > Bindings** for Production and Preview:

- KV namespace binding name: `OTP_STORE`
- Namespace ID: `a6f4c9edeac04763a6a96f1e1dfef016`

Add these Pages environment values:

- Secret `RESEND_API_KEY`: a valid Resend API key.
- Variable or secret `OTP_FROM_EMAIL`: a sender address on a Resend-verified domain, for example `Ezra <verify@your-domain.com>` or `verify@your-domain.com`.
- Secret `OTP_HMAC_SECRET`: a random secret containing at least 32 characters.

Redeploy after configuring bindings and values. `send-otp` reads the binding through `context.env.OTP_STORE`; it does not read a worker-global `OTP_STORE`.

Resend failures now return `resendStatus` and `resendError` in the JSON response, and storage failures identify `OTP_STORE`. The frontend displays those API messages.

## Direct-upload command from cmd.exe

```bat
cd /d C:\path\to\Ezra-hospital-and-chronic-care
npx wrangler login
npx wrangler pages deploy . --project-name ezra-health --branch=main --commit-dirty=true
```

The existing project name is `ezra-health`.

## Test

```bat
curl.exe -i https://ezra-health.pages.dev/api/send-otp
curl.exe -i -X POST https://ezra-health.pages.dev/api/send-otp -H "Content-Type: application/json" -d "{\"email\":\"you@example.com\"}"
```

For a `503`, the response identifies the exact missing `OTP_STORE`, `RESEND_API_KEY`, `OTP_FROM_EMAIL`, or `OTP_HMAC_SECRET` item. For a `502`, inspect `resendStatus` and `resendError`; confirm that `OTP_FROM_EMAIL` is verified in Resend and authorized for the Resend API key.
