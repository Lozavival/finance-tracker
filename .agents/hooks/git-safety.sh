#!/usr/bin/env python3
import json
import re
import subprocess
import sys


def allow():
    sys.stdout.write('{"decision": "allow"}\n')
    sys.exit(0)


def deny(reason: str):
    sys.stdout.write(json.dumps({"decision": "deny", "reason": reason}) + "\n")
    sys.exit(0)


def split_segments(cmd: str) -> list[str]:
    segments = []
    cur = []
    quote = None
    i = 0
    n = len(cmd)
    while i < n:
        ch = cmd[i]
        if quote == "'":
            if ch == "'":
                quote = None
            cur.append(ch)
            i += 1
            continue
        if quote == '"':
            if ch == "\\":
                cur.append(ch)
                if i + 1 < n:
                    i += 1
                    cur.append(cmd[i])
                i += 1
                continue
            if ch == '"':
                quote = None
            cur.append(ch)
            i += 1
            continue
        if ch == "\\":
            cur.append(ch)
            if i + 1 < n:
                i += 1
                cur.append(cmd[i])
            i += 1
            continue
        if ch in ("'", '"'):
            quote = ch
            cur.append(ch)
            i += 1
            continue
        if ch in ("\n", ";"):
            seg = "".join(cur).strip()
            if seg:
                segments.append(seg)
            cur = []
            i += 1
            continue
        if ch == "&" and i + 1 < n and cmd[i + 1] == "&":
            seg = "".join(cur).strip()
            if seg:
                segments.append(seg)
            cur = []
            i += 2
            continue
        if ch == "|" and i + 1 < n and cmd[i + 1] == "|":
            seg = "".join(cur).strip()
            if seg:
                segments.append(seg)
            cur = []
            i += 2
            continue
        if ch in ("|", "&"):
            seg = "".join(cur).strip()
            if seg:
                segments.append(seg)
            cur = []
            i += 1
            continue
        cur.append(ch)
        i += 1
    seg = "".join(cur).strip()
    if seg:
        segments.append(seg)
    return segments


def tokenize(segment: str) -> list[str]:
    tokens = []
    cur = []
    has_token = False
    quote = None
    i = 0
    n = len(segment)
    while i < n:
        ch = segment[i]
        if quote == "'":
            if ch == "'":
                quote = None
            else:
                cur.append(ch)
            has_token = True
            i += 1
            continue
        if quote == '"':
            if ch == "\\":
                if i + 1 < n:
                    i += 1
                    cur.append(segment[i])
            elif ch == '"':
                quote = None
            else:
                cur.append(ch)
            has_token = True
            i += 1
            continue
        if ch == "\\":
            if i + 1 < n:
                i += 1
                cur.append(segment[i])
            has_token = True
            i += 1
            continue
        if ch in ("'", '"'):
            quote = ch
            has_token = True
            i += 1
            continue
        if ch.isspace():
            if has_token:
                tokens.append("".join(cur))
                cur = []
                has_token = False
            i += 1
            continue
        cur.append(ch)
        has_token = True
        i += 1
    if has_token:
        tokens.append("".join(cur))
    return tokens


GLOBAL_VALUE_FLAGS = {
    "-C",
    "-c",
    "--git-dir",
    "--work-tree",
    "--namespace",
    "--super-prefix",
    "--config-env",
}

SUBCMD_VALUE_FLAGS = {
    "-m",
    "--message",
    "-F",
    "--file",
    "--fixup",
    "--squash",
    "-C",
    "-c",
    "--reuse-message",
    "--reedit-message",
    "--author",
    "--date",
    "-t",
    "--template",
    "--cleanup",
    "--repo",
    "-o",
    "--push-option",
    "--receive-pack",
    "--exec",
}

ENV_ASSIGN_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
SHORT_CLUSTER_RE = re.compile(r"^-[A-Za-z]+$")


def check_git_tokens(tokens: list[str], cwd: str):
    idx = 0
    while idx < len(tokens) and ENV_ASSIGN_RE.match(tokens[idx]):
        idx += 1
    if idx >= len(tokens):
        return

    bin_name = tokens[idx]
    if bin_name != "git" and not bin_name.endswith("/git"):
        return
    idx += 1

    subcmd = None
    while idx < len(tokens):
        t = tokens[idx]
        if t == "--":
            idx += 1
            break
        if t.startswith("-"):
            if t == "--no-verify":
                deny("Blocked by git-safety-guard: --no-verify is forbidden.")
            if t in GLOBAL_VALUE_FLAGS:
                idx += 2
            else:
                idx += 1
            continue
        subcmd = t
        idx += 1
        break

    if not subcmd:
        return

    positionals = []
    after_double_dash = False

    while idx < len(tokens):
        t = tokens[idx]
        if not after_double_dash and t == "--":
            after_double_dash = True
            idx += 1
            continue

        if not after_double_dash and t.startswith("-"):
            if t == "--no-verify":
                deny("Blocked by git-safety-guard: --no-verify is forbidden (Husky hooks must run).")

            if subcmd == "commit":
                if t == "-n" or (SHORT_CLUSTER_RE.match(t) and "n" in t[1:]):
                    deny("Blocked by git-safety-guard: git commit -n (--no-verify) is forbidden.")

            if subcmd == "push":
                if t in ("--force", "-f") or (SHORT_CLUSTER_RE.match(t) and "f" in t[1:]):
                    deny(
                        "Blocked by git-safety-guard: bare force push (--force / -f) is forbidden; "
                        "use explicit --force-with-lease=<branch>:<expected>."
                    )
                if t == "--force-with-lease":
                    deny(
                        "Blocked by git-safety-guard: bare --force-with-lease is forbidden; "
                        "specify --force-with-lease=<branch>:<expected>."
                    )
                if t.startswith("--force-with-lease="):
                    spec = t[len("--force-with-lease="):]
                    ref_part, sep, sha_part = spec.partition(":")
                    if not sep or not ref_part.strip() or not sha_part.strip():
                        deny(
                            "Blocked by git-safety-guard: --force-with-lease must explicitly "
                            "include <branch>:<expected>."
                        )

            if t in SUBCMD_VALUE_FLAGS:
                idx += 2
                continue
            idx += 1
            continue

        positionals.append(t)
        idx += 1

    if subcmd == "push":
        refspecs = positionals[1:]
        for refspec in refspecs:
            if refspec.startswith("+"):
                deny(
                    "Blocked by git-safety-guard: implicit force refspec (+) is forbidden; "
                    "use explicit --force-with-lease=<branch>:<expected>."
                )
            _, sep, dest_raw = refspec.partition(":")
            dest = (dest_raw if sep else refspec).removeprefix("refs/heads/")
            if dest in ("main", "develop"):
                deny(
                    f'Blocked by git-safety-guard: pushing directly to protected branch "{dest}" is forbidden.'
                )

        if not refspecs:
            try:
                res = subprocess.run(
                    ["git", "branch", "--show-current"],
                    cwd=cwd,
                    capture_output=True,
                    text=True,
                    timeout=2,
                )
                current_branch = res.stdout.strip()
                if current_branch in ("main", "develop"):
                    deny(
                        f'Blocked by git-safety-guard: pushing while checked out on protected branch "{current_branch}" is forbidden.'
                    )
            except Exception:
                pass


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        allow()

    cmd_line = payload.get("toolCall", {}).get("args", {}).get("CommandLine")
    cwd = payload.get("cwd") or "."
    if not isinstance(cmd_line, str) or not cmd_line.strip():
        allow()

    for seg in split_segments(cmd_line):
        check_git_tokens(tokenize(seg), cwd)

    allow()


if __name__ == "__main__":
    main()
