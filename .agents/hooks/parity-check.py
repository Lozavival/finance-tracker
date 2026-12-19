#!/usr/bin/env python3
import json
import os
import re
import subprocess
import sys
import tempfile


def allow():
    sys.stdout.write('{"decision": "allow"}\n')
    sys.exit(0)


def resolve_cwd(payload: dict) -> str:
    cwd = payload.get("cwd")
    if isinstance(cwd, str) and cwd.strip():
        return cwd
    ws = payload.get("workspacePaths") or []
    if isinstance(ws, list) and ws and isinstance(ws[0], str) and ws[0].strip():
        return ws[0]
    return "."


def state_file_path(payload: dict) -> str:
    artifact_dir = payload.get("artifactDirectoryPath")
    if isinstance(artifact_dir, str) and artifact_dir.strip():
        return os.path.join(artifact_dir, "scratch", ".parity_edited_files.txt")
    conv_id = payload.get("conversationId") or "default"
    safe_conv_id = re.sub(r"[^a-zA-Z0-9._-]", "_", str(conv_id))
    return os.path.join(tempfile.gettempdir(), f"agy-parity-{safe_conv_id}.txt")


def to_repo_relative_posix(raw_path: str, cwd: str) -> str:
    cleaned = raw_path.strip().replace("\\", "/")
    if not cleaned:
        return ""
    try:
        abs_cwd = os.path.realpath(cwd)
        abs_path = os.path.realpath(cleaned if os.path.isabs(cleaned) else os.path.join(abs_cwd, cleaned))
        rel = os.path.relpath(abs_path, abs_cwd).replace("\\", "/")
        return rel
    except Exception:
        return cleaned


def handle_post_tool_use(payload: dict):
    if payload.get("error"):
        sys.stdout.write("{}\n")
        sys.exit(0)

    args = payload.get("toolCall", {}).get("args", {})
    if not isinstance(args, dict):
        sys.stdout.write("{}\n")
        sys.exit(0)

    raw_path = args.get("Path") or args.get("path") or args.get("TargetFile") or ""
    if not isinstance(raw_path, str) or not raw_path.strip():
        sys.stdout.write("{}\n")
        sys.exit(0)

    cwd = resolve_cwd(payload)
    rel_path = to_repo_relative_posix(raw_path, cwd)
    if rel_path:
        path_file = state_file_path(payload)
        try:
            os.makedirs(os.path.dirname(path_file), exist_ok=True)
            with open(path_file, "a", encoding="utf-8") as fh:
                fh.write(rel_path + "\n")
        except Exception:
            pass

    sys.stdout.write("{}\n")
    sys.exit(0)


def handle_stop(payload: dict):
    if payload.get("terminationReason") != "NO_TOOL_CALL" or payload.get("continuationActive") is True:
        allow()

    path_file = state_file_path(payload)
    edited_in_session: set[str] = set()
    try:
        if os.path.isfile(path_file):
            with open(path_file, "r", encoding="utf-8") as fh:
                edited_in_session = {line.strip() for line in fh if line.strip()}
    except Exception:
        allow()

    if not edited_in_session:
        allow()

    cwd = resolve_cwd(payload)
    try:
        res = subprocess.run(
            ["git", "status", "--porcelain"],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=2,
        )
        if res.returncode != 0:
            allow()
    except Exception:
        allow()

    changed = set()
    for line in res.stdout.splitlines():
        if len(line) < 4:
            continue
        status = line[:2]
        if status == "??":
            continue
        path = line[3:].strip()
        if " -> " in path:
            path = path.split(" -> ", 1)[1].strip()
        changed.add(path.replace("\\", "/"))

    agent_modified = edited_in_session & changed
    issues = []

    if "src/db/schema.ts" in agent_modified and "src/db/client.ts" not in changed:
        issues.append(
            "Drizzle/SQLite DDL parity: src/db/schema.ts changed without "
            "src/db/client.ts (SCHEMA_DDL and existing-DB migrations)."
        )

    if issues:
        reason = "Parity check before finishing:\n- " + "\n- ".join(issues)
        sys.stdout.write(json.dumps({"decision": "continue", "reason": reason}) + "\n")
        sys.exit(0)

    try:
        if os.path.isfile(path_file):
            os.remove(path_file)
    except Exception:
        pass

    allow()


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        allow()

    if payload.get("hookEventName") == "PostToolUse":
        handle_post_tool_use(payload)

    handle_stop(payload)


if __name__ == "__main__":
    main()
