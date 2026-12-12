#!/usr/bin/env python3
import json
import subprocess
import sys


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        sys.stdout.write("{}\n")
        return

    cwd = payload.get("cwd")
    if not cwd:
        ws = payload.get("workspacePaths") or []
        cwd = ws[0] if ws else "."

    try:
        br = subprocess.run(
            ["git", "branch", "--show-current"],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=2,
        )
        if br.returncode != 0:
            sys.stdout.write("{}\n")
            return
        branch = br.stdout.strip() or "(detached)"

        st = subprocess.run(
            ["git", "status", "--porcelain"],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=2,
        )
        staged = 0
        modified = 0
        untracked = []
        if st.returncode == 0:
            for line in st.stdout.splitlines():
                if len(line) < 3:
                    continue
                if line.startswith("?? "):
                    untracked.append(line[3:].strip())
                    continue
                if line[0] != " ":
                    staged += 1
                if line[1] != " ":
                    modified += 1

        untracked_str = str(len(untracked))
        if untracked:
            shown = ", ".join(untracked[:5])
            if len(untracked) > 5:
                shown += ", ..."
            untracked_str = f"{len(untracked)} ({shown})"

        summary = (
            f"Repo snapshot: branch={branch} | "
            f"staged={staged} modified={modified} untracked={untracked_str}"
        )

        ah = subprocess.run(
            ["git", "rev-list", "--count", "HEAD..origin/develop"],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=2,
        )
        if ah.returncode == 0 and ah.stdout.strip().isdigit():
            summary += f" | origin/develop ahead={ah.stdout.strip()}"

        out = {"injectSteps": [{"systemMessage": {"systemMessage": summary}}]}
        sys.stdout.write(json.dumps(out) + "\n")
    except Exception:
        sys.stdout.write("{}\n")


if __name__ == "__main__":
    main()
