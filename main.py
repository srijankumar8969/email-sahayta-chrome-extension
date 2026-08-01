"""
FastAPI backend for the AI Reply Gmail extension.

Responsibilities:
- Receives cleaned thread text from the extension (never raw Gmail creds)
- Builds a prompt (system instructions + thread + user tone/style prefs)
- Calls the Claude API server-side (API key never touches the client)
- Returns 2-3 reply variants
"""

import os
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import anthropic

from database import SessionLocal, engine, Base
import models

Base.metadata.create_all(bind=engine)

app = FastAPI(title="AI Reply Backend")

# Lock this down to your extension's origin in production
# (chrome-extension://<your-extension-id>)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

client = anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])
MODEL = "claude-sonnet-4-6"


# --- Schemas ---------------------------------------------------------------

class ThreadMessage(BaseModel):
    from_: str = ""
    to: str = ""
    subject: str = ""
    date: str = ""
    body: str = ""

    class Config:
        fields = {"from_": "from"}


class Prefs(BaseModel):
    tone: Optional[str] = "professional"
    signature: Optional[str] = ""


class GenerateReplyRequest(BaseModel):
    messages: list[ThreadMessage]
    prefs: Optional[Prefs] = Prefs()


class ReplyVariant(BaseModel):
    label: str
    body: str


class GenerateReplyResponse(BaseModel):
    variants: list[ReplyVariant]


# --- Prompt construction -----------------------------------------------------

def build_thread_context(messages: list[ThreadMessage]) -> str:
    parts = []
    for m in messages[-6:]:  # cap context — last 6 messages is usually plenty
        parts.append(f"From: {m.from_}\nDate: {m.date}\nSubject: {m.subject}\n\n{m.body}")
    return "\n\n---\n\n".join(parts)


def build_system_prompt(prefs: Prefs) -> str:
    return (
        "You draft email replies on behalf of the user, based on an email thread. "
        f"Tone: {prefs.tone}. "
        "Write only the reply body — no subject line, no explanation of your choices. "
        "Keep it concise and natural, matching how a real person would reply. "
        + (f"Sign off with:\n{prefs.signature}" if prefs.signature else "")
    )


VARIANT_LABELS = ["Short", "Standard", "Detailed"]


def generate_variant(system_prompt: str, thread_context: str, label: str) -> str:
    instruction = {
        "Short": "Keep this reply to 1-2 sentences.",
        "Standard": "Write a normal-length reply, a short paragraph.",
        "Detailed": "Write a thorough reply that addresses every point raised.",
    }[label]

    response = client.messages.create(
        model=MODEL,
        max_tokens=400,
        system=system_prompt,
        messages=[
            {
                "role": "user",
                "content": f"Email thread:\n\n{thread_context}\n\n{instruction}\n\nDraft the reply:",
            }
        ],
    )
    return "".join(block.text for block in response.content if block.type == "text").strip()


# --- Routes -----------------------------------------------------------------

@app.post("/generate-reply", response_model=GenerateReplyResponse)
def generate_reply(req: GenerateReplyRequest):
    if not req.messages:
        raise HTTPException(status_code=400, detail="No thread messages provided")

    system_prompt = build_system_prompt(req.prefs)
    thread_context = build_thread_context(req.messages)

    try:
        variants = [
            ReplyVariant(label=label, body=generate_variant(system_prompt, thread_context, label))
            for label in VARIANT_LABELS
        ]
    except anthropic.APIError as e:
        raise HTTPException(status_code=502, detail=f"LLM error: {e}")

    return GenerateReplyResponse(variants=variants)


@app.get("/health")
def health():
    return {"status": "ok"}
