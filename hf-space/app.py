import os
import hmac
import json
import time
import base64
import hashlib
import tempfile
import traceback
from datetime import datetime, timezone

import gradio as gr
import spaces
import torch
from diffusers import LTXPipeline
from diffusers.utils import export_to_video
from supabase import create_client

MODEL_ID = "Lightricks/LTX-Video-0.9.5"
BUCKET = os.getenv("SUPABASE_STORAGE_BUCKET", "generated-videos")
TICKET_SECRET = os.environ["GENERATION_TICKET_SECRET"]
SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_ROLE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

# ZeroGPU registers the model at module scope; inference runs only inside
# the decorated function, where the real GPU allocation is active.
pipe = LTXPipeline.from_pretrained(MODEL_ID, torch_dtype=torch.bfloat16).to("cuda")


def verify_ticket(ticket, generation_id):
    if not isinstance(ticket, str) or len(ticket) > 2048:
        raise ValueError("Invalid generation ticket.")
    parts = ticket.split(".")
    if len(parts) != 2:
        raise ValueError("Invalid generation ticket.")
    encoded, supplied_signature = parts
    expected_signature = hmac.new(TICKET_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    try:
        actual_signature = base64.urlsafe_b64decode(supplied_signature + "=" * (-len(supplied_signature) % 4))
    except Exception as exc:
        raise ValueError("Invalid generation ticket signature.") from exc
    if not hmac.compare_digest(expected_signature, actual_signature):
        raise ValueError("Invalid generation ticket signature.")
    try:
        payload = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
    except Exception as exc:
        raise ValueError("Invalid generation ticket payload.") from exc
    if payload.get("generation_id") != generation_id:
        raise ValueError("Ticket does not match this generation.")
    if int(payload.get("expires_at", 0)) < int(time.time()):
        raise ValueError("Generation ticket expired.")
    return payload


def claim_generation(generation_id, user_id):
    result = (
        supabase.table("generations")
        .update({"status": "processing", "started_at": datetime.now(timezone.utc).isoformat(), "error": None})
        .eq("id", generation_id).eq("user_id", user_id).eq("status", "queued")
        .select("id,prompt,duration,aspect_ratio").execute()
    )
    if not result.data:
        raise ValueError("This generation was already claimed or is no longer available.")
    return result.data[0]


@spaces.GPU(duration=180)
def run_ltx(prompt, seconds, aspect_ratio):
    dimensions = {"16:9": (768, 448), "9:16": (448, 768), "1:1": (512, 512)}
    width, height = dimensions[aspect_ratio]
    fps = 24
    frames = ((int(seconds * fps) + 7) // 8) * 8 + 1
    result = pipe(
        prompt=prompt,
        negative_prompt="blurry, jittery motion, flicker, distorted anatomy, low quality, text, watermark",
        width=width, height=height, num_frames=frames,
        num_inference_steps=20, guidance_scale=3.0,
    )
    output_path = os.path.join(tempfile.gettempdir(), f"elvo-{int(time.time() * 1000)}.mp4")
    export_to_video(result.frames[0], output_path, fps=fps)
    return output_path


def mark_failed(generation_id, user_id, message):
    supabase.table("generations").update({
        "status": "failed", "error": str(message)[:500],
        "completed_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", generation_id).eq("user_id", user_id).eq("status", "processing").execute()


def generate(prompt, seconds, aspect_ratio, generation_id, ticket):
    prompt = str(prompt or "").strip()
    if not prompt or len(prompt) > 1200:
        raise gr.Error("Prompt must contain 1–1200 characters.")
    seconds = int(seconds)
    if seconds not in (2, 3, 4):
        raise gr.Error("Unsupported duration.")
    if aspect_ratio not in ("16:9", "9:16", "1:1"):
        raise gr.Error("Unsupported aspect ratio.")

    payload = None
    claimed = False
    output_path = None
    try:
        payload = verify_ticket(ticket, generation_id)
        generation = claim_generation(generation_id, payload["user_id"])
        claimed = True
        # Compare all submitted parameters against the authenticated DB job.
        if prompt != generation["prompt"] or seconds != int(generation["duration"]) or aspect_ratio != generation["aspect_ratio"]:
            raise ValueError("Generation parameters do not match the queued job.")

        output_path = run_ltx(prompt, seconds, aspect_ratio)
        with open(output_path, "rb") as video_file:
            video_bytes = video_file.read()

        storage_path = f"{payload['user_id']}/{generation_id}.mp4"
        supabase.storage.from_(BUCKET).upload(
            storage_path, video_bytes,
            file_options={"content-type": "video/mp4", "upsert": "true"},
        )
        supabase.table("generations").update({
            "status": "completed", "video_path": storage_path, "error": None,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }).eq("id", generation_id).eq("user_id", payload["user_id"]).eq("status", "processing").execute()
        return "Generation completed. Return to ELVO AI STUDIO to view your video."
    except Exception as exc:
        traceback.print_exc()
        # Invalid tickets must never be able to alter arbitrary generation rows.
        if claimed and payload:
            try:
                mark_failed(generation_id, payload["user_id"], exc)
            except Exception:
                traceback.print_exc()
        raise gr.Error(str(exc)[:400])
    finally:
        if output_path and os.path.exists(output_path):
            try:
                os.remove(output_path)
            except OSError:
                pass


demo = gr.Interface(
    fn=generate,
    inputs=[
        gr.Textbox(label="Prompt", lines=4, max_lines=8),
        gr.Radio(choices=[2, 3, 4], value=2, label="Duration (seconds)"),
        gr.Radio(choices=["16:9", "9:16", "1:1"], value="16:9", label="Aspect ratio"),
        gr.Textbox(label="Generation ID"),
        gr.Textbox(label="Signed ticket", type="password"),
    ],
    outputs=gr.Textbox(label="Generation status"),
    api_name="generate",
    title="ELVO AI STUDIO GPU Worker",
    description="Private generation worker. Submit requests from the authenticated ELVO AI STUDIO application.",
)
demo.queue(default_concurrency_limit=1, max_size=8).launch()
