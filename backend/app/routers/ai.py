"""In app AI assistant. Uses the Anthropic API with the shared tool layer."""

import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..deps import current_user
from ..models import User
from ..services.tools import TOOLS, run_tool

settings = get_settings()
router = APIRouter(prefix="/ai", tags=["ai"])

SYSTEM = (
    "You are the assistant inside an auto broker desking and CRM app. "
    "Use the tools to look up the user's own CRM, quotes, inventory and rate sheet. "
    "Never invent payments, rates or customer details; if a tool returns nothing, say so. "
    "Keep answers short. Payments are estimates subject to credit approval."
)
MAX_TOOL_ROUNDS = 6


class ChatMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(max_length=20000)


class ChatIn(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=50)


@router.get("/status")
def status(user: User = Depends(current_user)):
    return {"configured": bool(settings.anthropic_api_key), "model": settings.ai_model, "tools": list(TOOLS)}


@router.post("/chat")
def chat(payload: ChatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not settings.anthropic_api_key:
        raise HTTPException(503, detail="AI assistant is not configured. Set ANTHROPIC_API_KEY on the server.")
    import anthropic

    client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
    tools = [{"name": n, "description": t["description"], "input_schema": t["schema"]} for n, t in TOOLS.items()]
    messages: list[dict] = [m.model_dump() for m in payload.messages]
    calls: list[dict] = []

    for _ in range(MAX_TOOL_ROUNDS):
        try:
            resp = client.messages.create(model=settings.ai_model, max_tokens=1500, system=SYSTEM, tools=tools, messages=messages)
        except anthropic.APIError as e:
            raise HTTPException(502, detail=f"AI provider error: {getattr(e, 'message', str(e))}")
        if resp.stop_reason != "tool_use":
            text = "".join(b.text for b in resp.content if b.type == "text")
            return {"reply": text, "tool_calls": calls}
        messages.append({"role": "assistant", "content": [b.model_dump() for b in resp.content]})
        results = []
        for block in resp.content:
            if block.type != "tool_use":
                continue
            out = run_tool(db, user, block.name, block.input)
            calls.append({"tool": block.name, "input": block.input})
            results.append({"type": "tool_result", "tool_use_id": block.id, "content": json.dumps(out, default=str)[:20000]})
        messages.append({"role": "user", "content": results})
    return {"reply": "I stopped after several tool calls without a final answer. Try a narrower question.", "tool_calls": calls}
