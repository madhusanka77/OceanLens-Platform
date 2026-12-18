"""Check the full Git index before committing. Never print a matched credential."""

from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PRIVATE = {
    ".oceanlens-private",
    ".oceanlens-ml",
    "backups",
    ".venv",
    "node_modules",
    ".git",
    "__pycache__",
    ".ssh",
    ".aws",
    ".gnupg",
    ".docker",
    ".kube",
    ".pypirc",
    ".npmrc",
    ".pgpass",
    "runtime.env",
    "login.txt",
    "credentials.json",
    "provider.env",
    "id_rsa",
    "id_ed25519",
    "pgdata",
}
BLOCKED = (
    ".dump",
    ".olcopy",
    ".sha256",
    ".sqlite",
    ".sqlite3",
    ".csv",
    ".pdf",
    ".bak",
    ".zip",
    ".gz",
    ".7z",
    ".tar",
    ".pem",
    ".p12",
    ".pfx",
    ".key",
    ".log",
    ".env",
    ".pgpass",
)
PATTERNS = {
    "private key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "token": rb"\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{50,}|AKIA[A-Z0-9]{16}|sk-[a-zA-Z0-9_-]{28,})",
    "JWT": rb"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}",
    "provider or database secret": rb"""(?im)^\s*(?:export\s+|set\s+)?["']?(?:GFW_API_TOKEN|POSTGRES_PASSWORD|APP_PASSWORD|LOGIN_HASH|DATABASE_URL)["']?\s*[:=]\s*["']?[^\s"'$#][^\s"']{3,}""",
    "bearer credential": rb"(?i)\bbearer\s+[a-z0-9_./+=-]{20,}",
    "embedded credentials": rb"(?i)(?:https?|postgres(?:ql)?)://[^\s/:@]{1,90}:[^\s/@]{4,}@",
}
RULES = {k: re.compile(v) for k, v in PATTERNS.items()}


def inspect(name, content):
    path = PurePosixPath(name.lower())
    issues = []
    if (
        PRIVATE.intersection(path.parts)
        or path.name.endswith(BLOCKED)
        or any(part.startswith(".env") for part in path.parts)
        and name != ".env.example"
        or (path.suffix == ".sql" and name != "backend/schema.sql")
    ):
        issues.append("private or exported file")
    if name == ".env.example" and content.strip() != b"GFW_API_TOKEN=":
        issues.append("template must be empty")
    if path.suffix not in {".png", ".jpg", ".woff2"}:
        for reason, regex in RULES.items():
            if regex.search(content):
                issues.append(reason)
    return issues


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def main():
    try:
        entries = git("ls-files", "-s", "-z").split(b"\0")
        names = set()
        failed = False
        for entry in filter(None, entries):
            meta, raw = entry.split(b"\t", 1)
            mode, oid, stage = meta.decode().split()
            name = raw.decode("utf-8")
            names.add(name)
            if mode not in {"100644", "100755"} or stage != "0":
                issues = ["unexpected mode, symlink, submodule or unresolved merge"]
            else:
                issues = inspect(name, git("cat-file", "blob", oid))
            if issues:
                print(f"{name!r} ... {', '.join(issues)}", file=sys.stderr)
                failed = True
        required = {
            ".gitignore",
            ".dockerignore",
            ".env.example",
            "backend/web/index.html",
            ".github/workflows/oceanlens.yml",
            "backend/data/sample.json",
            "Dockerfile",
        }
        if not required.issubset(names):
            print(
                "Missing staged project files. Stage the clean release before checking.",
                file=sys.stderr,
            )
            return 1
        print(
            f"Checked {len(names)} tracked or staged files. "
            + ("Review findings." if failed else "No rule matched.")
        )
        return int(failed)
    except (OSError, subprocess.CalledProcessError, UnicodeError, ValueError):
        print(
            "Cannot inspect the index. Run this command inside the prepared Git repository.",
            file=sys.stderr,
        )
        return 2


if __name__ == "__main__":
    sys.exit(main())
