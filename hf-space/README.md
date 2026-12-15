---
title: ELVO AI STUDIO GPU
emoji: 🎬
colorFrom: purple
colorTo: indigo
sdk: gradio
sdk_version: 5.44.1
python_version: 3.10
app_file: app.py
pinned: false
---

# ELVO AI STUDIO GPU worker

This Gradio Space is the GPU worker for the ELVO AI STUDIO Next.js application.

Select **ZeroGPU** hardware in Space settings. Configure these Space secrets:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GENERATION_TICKET_SECRET`

The app uses the LTX-Video 0.9.5 Diffusers pipeline. Review the model license before commercial use.
