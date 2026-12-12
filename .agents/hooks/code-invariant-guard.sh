#!/usr/bin/env python3
import json
import re
import sys


def allow():
    sys.stdout.write('{"decision": "allow"}\n')
    sys.exit(0)


def deny(reason: str):
    sys.stdout.write(json.dumps({"decision": "deny", "reason": reason}) + "\n")
    sys.exit(0)


TAILWIND_COLOR_RE = re.compile(
    r"\b(?:emerald|cyan|amber|rose|violet|indigo|sky|blue|red|green|yellow|slate|zinc|gray)"
    r"-(?:50|100|200|300|400|500|600|700|800|900|950)\b"
)
COLOR_VAR_COLLISION_RE = re.compile(r"--color-[a-z0-9-]+-(?:dot|raw)\b")
SONNER_IMPORT_RE = re.compile(r"from\s+['\"]sonner['\"]")
FTS_WRITE_RE = re.compile(
    r"\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+transactions_fts\b",
    re.IGNORECASE,
)


def extract_written_text(args: dict) -> str:
    parts = []
    for key in ("Content", "content", "CodeContent", "Replacement", "replacement", "ReplacementContent"):
        val = args.get(key)
        if isinstance(val, str) and val:
            parts.append(val)

    for edits_key in ("Edits", "edits"):
        edits = args.get(edits_key)
        if isinstance(edits, list):
            for item in edits:
                if isinstance(item, dict):
                    rep = item.get("Replacement") or item.get("replacement")
                    if isinstance(rep, str) and rep:
                        parts.append(rep)
    return "\n".join(parts)


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        allow()

    args = payload.get("toolCall", {}).get("args", {})
    if not isinstance(args, dict):
        allow()

    raw_path = args.get("Path") or args.get("path") or args.get("TargetFile") or ""
    if not isinstance(raw_path, str) or not raw_path.strip():
        allow()

    path = raw_path.replace("\\", "/")
    text = extract_written_text(args)
    if not text:
        allow()

    is_ui_or_styles = bool(re.search(r"(^|/)src/(?:app|styles)/", path))
    is_src = bool(re.search(r"(^|/)src/", path))
    is_sonner_allowed = path.endswith("src/app/state/NotificationsContext.tsx") or path.endswith(
        "src/app/components/primitives/sonner.tsx"
    )
    is_fts_write_allowed = path.endswith("src/db/client.ts")

    if is_ui_or_styles:
        m_color = TAILWIND_COLOR_RE.search(text)
        if m_color:
            deny(
                f'Blocked by code-invariant-guard: hardcoded Tailwind palette class "{m_color.group(0)}" '
                "is forbidden in src/app/ and src/styles/. Use semantic tokens "
                "(theme-*, bg-card, text-foreground, border-border/40)."
            )

        m_var = COLOR_VAR_COLLISION_RE.search(text)
        if m_var:
            deny(
                f'Blocked by code-invariant-guard: "{m_var.group(0)}" collides with Tailwind v4 '
                "--color-* namespace. Use --accent-*-dot or --accent-*-raw instead."
            )

        if not is_sonner_allowed and SONNER_IMPORT_RE.search(text):
            deny(
                "Blocked by code-invariant-guard: direct import from 'sonner' is forbidden outside "
                "NotificationsContext.tsx and primitives/sonner.tsx. Use useNotify() / useNotifications()."
            )

    if is_src and not is_fts_write_allowed and FTS_WRITE_RE.search(text):
        deny(
            "Blocked by code-invariant-guard: direct writes to transactions_fts are forbidden outside "
            "src/db/client.ts (transactions_fts is maintained strictly by SQLite triggers)."
        )

    allow()


if __name__ == "__main__":
    main()
