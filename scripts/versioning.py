#!/usr/bin/env python3
"""Set or check MeloAmp's calendar version.

MeloAmp uses Calendar Versioning ``YYYY.M.PATCH``: the release date in
America/Chicago, an unpadded month, and a patch sequence that starts at zero
each month. A release candidate appends ``-rc.N``. This is the Melodee
ecosystem's application track (ADR-0016), matching the Admin UI, Auth UI, CLI
and Android app.

``VERSION`` is the authority. ``src/ui/package.json`` and
``src/electron/package.json`` must carry the same value, and ``CHANGELOG.md``
must have matching ``[<version>]`` and ``[Unreleased]`` sections.

Usage:
    python3 scripts/versioning.py --next          # print the next CalVer
    python3 scripts/versioning.py 2026.12.0       # update VERSION and manifests
    python3 scripts/versioning.py --check         # verify consistency
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import subprocess
import zoneinfo
from pathlib import Path
from typing import Optional

ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "VERSION"
CHANGELOG = ROOT / "CHANGELOG.md"
PACKAGES = (
    ROOT / "src" / "ui" / "package.json",
    ROOT / "src" / "electron" / "package.json",
)
try:
    TIME_ZONE = zoneinfo.ZoneInfo("America/Chicago")
except zoneinfo.ZoneInfoNotFoundError:  # pragma: no cover - minimal containers
    TIME_ZONE = dt.timezone.utc

CALVER = re.compile(
    r"^(?P<year>(?:19|20)\d{2})\.(?P<month>\d{1,2})\.(?P<patch>\d+)"
    r"(?P<suffix>-rc\.\d+)?$"
)
CHANGELOG_HEADING = re.compile(r"^##\s+\[(?P<version>[^\]]+)\]", re.MULTILINE)
PACKAGE_VERSION = re.compile(
    r'^(?P<prefix>\s*"version"\s*:\s*")[^"]*(?P<suffix>")', re.MULTILINE
)
GIT_TAG = re.compile(r"^v(?P<version>.+)$")


def parse(version: str) -> Optional[re.Match]:
    """Return the CalVer match for *version*, or None when it is not valid."""
    match = CALVER.fullmatch(version.strip())
    if not match:
        return None
    if not 1 <= int(match["month"]) <= 12:
        return None
    return match


def read_version() -> str:
    return VERSION_FILE.read_text(encoding="utf-8").strip()


def package_version(path: Path) -> str:
    return str(json.loads(path.read_text(encoding="utf-8")).get("version", ""))


def changelog_versions() -> list[str]:
    return CHANGELOG_HEADING.findall(CHANGELOG.read_text(encoding="utf-8"))


def git_tags() -> list[str]:
    try:
        result = subprocess.run(
            ("git", "tag", "--list", "v*"),
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return []
    if result.returncode:
        return []
    versions = []
    for line in result.stdout.splitlines():
        match = GIT_TAG.fullmatch(line.strip())
        if match:
            versions.append(match["version"])
    return versions


def next_version(today: Optional[dt.date] = None) -> str:
    """Return the next ``YYYY.M.PATCH`` for the current month in America/Chicago."""
    today = today or dt.datetime.now(TIME_ZONE).date()
    candidates = [package_version(path) for path in PACKAGES]
    if VERSION_FILE.is_file():
        candidates.append(read_version())
    candidates.extend(changelog_versions())
    candidates.extend(git_tags())

    released = []
    for candidate in candidates:
        match = parse(candidate)
        if (
            match
            and not match["suffix"]
            and int(match["year"]) == today.year
            and int(match["month"]) == today.month
        ):
            released.append(int(match["patch"]))

    # A pending release candidate is promoted to its stable patch, not replaced
    # by a new one (for example 2026.12.0-rc.0 -> 2026.12.0).
    if VERSION_FILE.is_file():
        current = parse(read_version())
        if (
            current
            and current["suffix"]
            and int(current["year"]) == today.year
            and int(current["month"]) == today.month
        ):
            patch = int(current["patch"])
            if patch not in released:
                return f"{today.year}.{today.month}.{patch}"

    patch = max(released) + 1 if released else 0
    return f"{today.year}.{today.month}.{patch}"


def problems() -> list[str]:
    """Return every CalVer consistency problem in the working tree."""
    issues: list[str] = []
    if not VERSION_FILE.is_file():
        issues.append("VERSION is missing; it is the CalVer authority")
        version = ""
    else:
        version = read_version()
        if parse(version) is None:
            issues.append(f"VERSION {version!r} is not CalVer YYYY.M.PATCH[-rc.N]")

    for path in PACKAGES:
        declared = package_version(path)
        if declared != version:
            issues.append(
                f"{path.relative_to(ROOT)} version {declared!r} != VERSION {version!r}"
            )

    changelog = CHANGELOG.read_text(encoding="utf-8")
    if not re.search(r"^##\s+\[Unreleased\]", changelog, re.MULTILINE):
        issues.append("CHANGELOG.md has no '## [Unreleased]' section")
    if version and not re.search(
        rf"^##\s+\[{re.escape(version)}\]", changelog, re.MULTILINE
    ):
        issues.append(f"CHANGELOG.md has no section for version {version}")
    return issues


def write_package_version(path: Path, version: str) -> None:
    text = path.read_text(encoding="utf-8")
    updated, count = PACKAGE_VERSION.subn(
        lambda match: f"{match['prefix']}{version}{match['suffix']}", text, count=1
    )
    if count != 1:
        raise SystemExit(f"{path.relative_to(ROOT)} has no top-level version field")
    path.write_text(updated, encoding="utf-8")


def set_version(version: str) -> None:
    if parse(version) is None:
        raise SystemExit(f"version {version!r} is not CalVer YYYY.M.PATCH[-rc.N]")
    VERSION_FILE.write_text(version + "\n", encoding="utf-8")
    for path in PACKAGES:
        write_package_version(path, version)
    print(
        f"VERSION, src/ui/package.json and src/electron/package.json set to {version}."
    )
    print(
        "Move the [Unreleased] entries under a new "
        f"'## [{version}] - YYYY-MM-DD' heading in the same change."
    )


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("version", nargs="?", help="CalVer version to set")
    parser.add_argument("--next", action="store_true", help="print the next CalVer")
    parser.add_argument("--check", action="store_true", help="verify consistency")
    args = parser.parse_args(argv)

    if sum(bool(value) for value in (args.version, args.next, args.check)) != 1:
        parser.error("choose one of: <version>, --next, --check")

    if args.next:
        print(next_version())
        return 0
    if args.check:
        issues = problems()
        if issues:
            for issue in issues:
                print(f"  - {issue}")
            return 1
        print(f"Version checks passed ({read_version()}).")
        return 0
    set_version(args.version)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
