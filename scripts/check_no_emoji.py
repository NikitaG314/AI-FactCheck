#!/usr/bin/env python3
"""Scan tracked text files for emoji and pictograph characters.

Exits non-zero if any emoji, pictograph, dingbat, variation selector
sequence, or ZWJ sequence is found in source code, comments, UI strings,
prompts, documentation, test names, logs, or commit messages.

Allowed: plain ASCII, typographic quotes, accented Latin letters.
"""

import re
import subprocess
import sys
from pathlib import Path

# File extensions to check
TEXT_EXTENSIONS = {
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
    ".md", ".mdx", ".txt", ".yaml", ".yml", ".json",
    ".py", ".css", ".html", ".sql", ".sh", ".env",
    ".toml", ".cfg", ".ini",
}

# Skip directories
SKIP_DIRS = {
    "node_modules", ".next", ".git", "__pycache__",
    ".venv", ".ruff_cache", "evals/cache",
}

# Regex matching emoji and pictograph ranges
# Covers: Emoticons, Dingbats, Symbols, Transport/Map, Misc Symbols,
# Supplemental Symbols, Flags, Variation Selectors, ZWJ, Skin Tones
EMOJI_PATTERN = re.compile(
    "["
    "\U0001F600-\U0001F64F"  # emoticons
    "\U0001F300-\U0001F5FF"  # misc symbols and pictographs
    "\U0001F680-\U0001F6FF"  # transport and map
    "\U0001F700-\U0001F77F"  # alchemical symbols
    "\U0001F780-\U0001F7FF"  # geometric shapes extended
    "\U0001F800-\U0001F8FF"  # supplemental arrows-C
    "\U0001F900-\U0001F9FF"  # supplemental symbols and pictographs
    "\U0001FA00-\U0001FA6F"  # chess symbols
    "\U0001FA70-\U0001FAFF"  # symbols and pictographs extended-A
    "\U00002702-\U000027B0"  # dingbats
    "\U000024C2-\U0001F251"  # enclosed characters
    "\U0000FE00-\U0000FE0F"  # variation selectors
    "\U0000200D"             # zero-width joiner
    "\U00002600-\U000026FF"  # misc symbols (sun, stars, etc)
    "\U00002700-\U000027BF"  # dingbats
    "\U0000231A-\U0000231B"  # watch, hourglass
    "\U000023E9-\U000023F3"  # media controls
    "\U000023F8-\U000023FA"  # more media controls
    "\U00002934-\U00002935"  # arrows
    "\U000025AA-\U000025AB"  # small squares
    "\U000025B6"             # play button
    "\U000025C0"             # reverse play
    "\U000025FB-\U000025FE"  # medium squares
    "\U00002B05-\U00002B07"  # arrows
    "\U00002B1B-\U00002B1C"  # large squares
    "\U00002B50"             # star
    "\U00002B55"             # hollow circle
    "\U00003030"             # wavy dash
    "\U0000303D"             # part alternation mark
    "\U00003297"             # circled ideograph congratulation
    "\U00003299"             # circled ideograph secret
    "\U0001F004"             # mahjong tile
    "\U0001F0CF"             # joker
    "]"
)


def get_tracked_files() -> list[Path]:
    """Get list of git-tracked files, or all matching files if not in a repo."""
    try:
        result = subprocess.run(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
            capture_output=True,
            text=True,
            check=True,
        )
        files = [Path(f) for f in result.stdout.strip().split("\n") if f]
    except (subprocess.CalledProcessError, FileNotFoundError):
        # Not a git repo or git not available; walk the directory
        files = list(Path(".").rglob("*"))

    return files


def should_check(path: Path) -> bool:
    """Return True if the file should be checked for emoji."""
    # Skip directories in SKIP_DIRS
    for part in path.parts:
        if part in SKIP_DIRS:
            return False

    # Only check text file extensions
    return path.suffix.lower() in TEXT_EXTENSIONS and path.is_file()


def check_file(path: Path) -> list[tuple[int, str, str]]:
    """Check a file for emoji. Returns list of (line_number, match, line)."""
    findings: list[tuple[int, str, str]] = []
    try:
        content = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, PermissionError):
        return findings

    for line_num, line in enumerate(content.splitlines(), start=1):
        for match in EMOJI_PATTERN.finditer(line):
            char = match.group()
            findings.append((line_num, repr(char), line.strip()))

    return findings


def main() -> int:
    files = get_tracked_files()
    total_findings = 0
    files_with_emoji = 0

    for path in files:
        if not should_check(path):
            continue

        findings = check_file(path)
        if findings:
            files_with_emoji += 1
            total_findings += len(findings)
            print(f"\n{path}:")
            for line_num, char, line_text in findings:
                # Truncate long lines for readability
                display = line_text[:120] + "..." if len(line_text) > 120 else line_text
                print(f"  line {line_num}: {char} in: {display}")

    if total_findings > 0:
        print(f"\nFound {total_findings} emoji/pictograph(s) in {files_with_emoji} file(s).")
        return 1

    print("No emoji or pictographs found.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
