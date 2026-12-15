# ELVO AI STUDIO

**Create beyond limits. Imagine in motion.**

ELVO AI STUDIO is an AI-powered video generation studio built with Next.js, JavaScript, Supabase, and open-weight video models. It turns text prompts into short video clips through shared cloud GPU infrastructure, with authenticated job tracking and private video storage.

> **Important:** Free GPU access is quota-limited and shared. Generation is not unlimited, guaranteed, or always immediately available. This project avoids paid per-generation video API providers; it does not eliminate infrastructure limits.

## Features

- Email/password authentication with Supabase Auth.
- Responsive text-to-video studio interface.
- LTX-Video 0.9.5 inference through a Hugging Face ZeroGPU Gradio Space.
- Authenticated generation records and per-user daily application limits.
- Private Supabase Storage bucket for generated MP4 files.
- Short-lived signed URLs for playback.
- HMAC-signed generation tickets between the Next.js app and GPU worker.
- Atomic job claiming to prevent ticket replay and duplicate processing.

## Architecture

```text
Browser
  ├── Next.js studio
  ├── Supabase Auth session
  └── Gradio Client
          │
          ▼
Next.js API ─── Supabase PostgreSQL
  ├── verifies user
  ├── creates queued job
  ├── enforces daily limit
  └── signs one-time job ticket
          │
          ▼
Hugging Face ZeroGPU Space
  ├── verifies ticket
  ├── atomically claims job
  ├── runs LTX-Video
  ├── uploads MP4 to private Supabase Storage
  └── marks job completed/failed
          │
          ▼
Next.js API returns owner-scoped status
and short-lived signed playback URL
```

## Technology

- **Frontend:** Next.js 15, React 19, JavaScript, CSS Modules
- **Authentication and database:** Supabase Auth, PostgreSQL, Row Level Security
- **File storage:** Supabase Storage
- **GPU worker:** Hugging Face Spaces, Gradio, ZeroGPU
- **Video model:** Lightricks LTX-Video 0.9.5
- **Deployment target:** Vercel (application) + Hugging Face Spaces (GPU worker)

## Repository layout

```text
app/
  api/generations/
    route.js
    [id]/route.js
  login/page.js
  globals.css
  layout.js
  page.js
components/
  AuthForm.js
  AuthForm.module.css
  Studio.js
  Studio.module.css
lib/
  generation-ticket.js
  supabase/
    admin.js
    browser.js
    server.js
supabase/migrations/001_initial.sql
hf-space/
  app.py
  requirements.txt
  README.md
middleware.js
.env.example
```

## Setup

### 1. Requirements

- Node.js 20 or later
- npm
- A Supabase project
- A Hugging Face account eligible to create a ZeroGPU Space

### 2. Supabase

1. Create a Supabase project.
2. Run `supabase/migrations/001_initial.sql` in the Supabase SQL Editor.
3. Create a **private** Storage bucket named `generated-videos`.
4. Keep the service-role key server-side only. Never add it to a `NEXT_PUBLIC_` variable.

### 3. Hugging Face GPU worker

1. Create a Gradio Space.
2. Select **ZeroGPU** hardware in the Space settings.
3. Upload the contents of `hf-space/` to the Space repository.
4. Add these Space secrets:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GENERATION_TICKET_SECRET`
5. Use the same `GENERATION_TICKET_SECRET` in the Next.js app and the Space.
6. Accept the model terms if Hugging Face requires it.

The application expects the Space ID in `owner/space-name` format.

### 4. Next.js application

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set real values in `.env.local`:

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SUPABASE_SERVICE_ROLE_KEY
HF_SPACE_ID=YOUR_HF_USERNAME/elvo-ai-studio-gpu
NEXT_PUBLIC_HF_SPACE_ID=YOUR_HF_USERNAME/elvo-ai-studio-gpu
GENERATION_TICKET_SECRET=THE_SAME_RANDOM_SECRET_USED_IN_THE_SPACE
SUPABASE_STORAGE_BUCKET=generated-videos
DAILY_GENERATION_LIMIT=2
```

Generate a strong shared secret with:

```bash
openssl rand -hex 32
```

### 5. Deployment

- Deploy the Next.js application to Vercel and configure the environment variables above.
- Deploy `hf-space/` as a separate Hugging Face Gradio Space with ZeroGPU hardware.
- Configure the Space secrets before testing generation.
- Run the SQL migration and create the private Storage bucket before using the application.

## Free GPU limits

Hugging Face documents a daily ZeroGPU quota for free accounts, with shared GPU capacity and queue priority. Quotas, hardware eligibility, queue behavior, and platform policies can change. The application also applies its own configurable per-user daily limit. Neither limit should be described as unlimited generation.

## Security considerations

- Service-role credentials are used only in server-side environments.
- The browser never receives the HMAC signing secret.
- Tickets are signed, expire, and can claim only a queued generation belonging to the ticket owner.
- The worker checks submitted prompt, duration, and aspect ratio against the database job.
- Invalid tickets cannot mark arbitrary generation rows as failed.
- Generation reads are scoped to the authenticated owner.
- Generated files belong in a private Storage bucket and are served with expiring signed URLs.
- Before a public production launch, add CAPTCHA or equivalent abuse protection, rate monitoring, cost/quota visibility, and an operational recovery process for jobs that time out.

## Current MVP scope

- Text-to-video only.
- Short 2–4 second clips.
- One MP4 output per job.
- Shared GPU availability and model startup can create queue delays.
- No promise of unlimited or uninterrupted generation.

## Licensing

The application starter code is MIT licensed. The LTX-Video model and its weights are governed by their own license and usage terms. Review the model card and license before commercial use.

## Contributing

Issues and pull requests are welcome. Please do not commit credentials, private user data, generated videos, or local environment files.
