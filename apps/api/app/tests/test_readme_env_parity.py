"""Pin the README's API env-var table against the vars `config.py` actually reads.

The README documents the backend's environment variables in its "Environment
variables (API)" table, and `apps/api/.env.example` points readers there. Nothing
guarded that the two agree, so the table could silently drift: a `Settings`
field added against a new env var but never documented, leaving operators unable
to discover it.

This pins read ⊆ documented — every env var `Settings.__init__` reads must appear
as a backticked NAME in that README section. It mirrors the deterministic doc/code
parity the suite already enforces elsewhere (e.g. the aggregates and config tests
pinning behaviour to a single source of truth).
"""
from __future__ import annotations

import re
from pathlib import Path

_TESTS = Path(__file__).resolve().parent                    # app/tests
_CONFIG = _TESTS.parents[0] / "core" / "config.py"          # app/core/config.py
_README = _TESTS.parents[3] / "README.md"                   # repo root

# config.py reads every env var either directly via os.getenv("NAME", ...) or
# through one of its private `_get_*("NAME", ...)` reader helpers (the module's
# own convention). Capture the first string-literal argument of both forms.
_ENV_READ_RE = re.compile(
    r"""os\.getenv\(\s*['"]([A-Z][A-Z0-9_]+)['"]"""
    r"""|_get_[a-z_]+\(\s*['"]([A-Z][A-Z0-9_]+)['"]"""
)

# A backticked ALL-CAPS token, e.g. `GEMINI_API_KEY`. One table cell can hold a
# pair ("`GEMINI_API_KEY` / `OPENAI_API_KEY`"), so scan tokens, not rows.
_DOC_TOKEN_RE = re.compile(r"`([A-Z][A-Z0-9_]+)`")


def _env_vars_read_in_config() -> set[str]:
    text = _CONFIG.read_text(encoding="utf-8")
    names: set[str] = set()
    for match in _ENV_READ_RE.finditer(text):
        names.add(match.group(1) or match.group(2))
    return names


def _documented_api_env_vars() -> set[str]:
    """Backticked names inside the README's 'Environment variables (API)' section.

    Scoped to that section so a var merely mentioned elsewhere in the README
    (or in the separate web table) does not count as documenting the API knob.
    """
    text = _README.read_text(encoding="utf-8")
    start = text.find("Environment variables (API)")
    assert start != -1, "README is missing the 'Environment variables (API)' section"
    rest = text[start + len("Environment variables (API)") :]
    end = rest.find("\n### ")  # next subsection heading, or end of file
    section = rest if end == -1 else rest[:end]
    return set(_DOC_TOKEN_RE.findall(section))


def test_config_env_scan_is_not_empty() -> None:
    # Guard the scanner: a refactor that renamed the reader helpers out of the
    # regex would yield an empty set and make the parity test pass vacuously.
    assert len(_env_vars_read_in_config()) >= 5


def test_every_config_env_var_is_documented() -> None:
    read = _env_vars_read_in_config()
    documented = _documented_api_env_vars()
    missing = read - documented
    assert not missing, (
        f"env vars read by Settings missing from the README (API) table: {sorted(missing)}"
    )
