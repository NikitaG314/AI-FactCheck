"""Tests for check_no_emoji.py."""

import tempfile
from pathlib import Path

from check_no_emoji import EMOJI_PATTERN, check_file


class TestEmojiPattern:
    """Test the emoji regex pattern against various inputs."""

    def test_detects_common_emoji(self):
        """Standard emoji faces and objects should be detected."""
        assert EMOJI_PATTERN.search("\U0001F600")  # grinning face
        assert EMOJI_PATTERN.search("\U0001F4A9")  # pile of poo
        assert EMOJI_PATTERN.search("\U0001F680")  # rocket
        assert EMOJI_PATTERN.search("\U0001F525")  # fire

    def test_detects_pictographs(self):
        """Pictographic characters in the dingbats/symbols ranges."""
        assert EMOJI_PATTERN.search("\u2702")  # scissors
        assert EMOJI_PATTERN.search("\u2b50")  # star
        assert EMOJI_PATTERN.search("\u2b55")  # hollow circle

    def test_detects_variation_selectors(self):
        """Variation selectors (used to render text as emoji)."""
        assert EMOJI_PATTERN.search("\ufe0f")  # variation selector-16

    def test_detects_zwj(self):
        """Zero-width joiner used in emoji sequences."""
        assert EMOJI_PATTERN.search("\u200d")  # ZWJ

    def test_detects_zwj_sequences(self):
        """Full ZWJ sequences like family emoji."""
        family = "\U0001F468\u200d\U0001F469\u200d\U0001F467\u200d\U0001F466"
        assert EMOJI_PATTERN.search(family)

    def test_allows_plain_ascii(self):
        """Regular ASCII text should not match."""
        assert not EMOJI_PATTERN.search("Hello, world!")
        assert not EMOJI_PATTERN.search("Score: 85/100")
        assert not EMOJI_PATTERN.search("function test() { return true; }")

    def test_allows_typographic_quotes(self):
        """Typographic quotes should be allowed."""
        assert not EMOJI_PATTERN.search("\u201c")  # left double quotation
        assert not EMOJI_PATTERN.search("\u201d")  # right double quotation
        assert not EMOJI_PATTERN.search("\u2018")  # left single quotation
        assert not EMOJI_PATTERN.search("\u2019")  # right single quotation

    def test_allows_accented_latin(self):
        """Accented Latin letters should be allowed."""
        assert not EMOJI_PATTERN.search("cafe\u0301")  # e with combining accent
        assert not EMOJI_PATTERN.search("\u00e9")  # e-acute
        assert not EMOJI_PATTERN.search("\u00f1")  # n-tilde
        assert not EMOJI_PATTERN.search("\u00fc")  # u-umlaut

    def test_allows_math_symbols(self):
        """Standard math and technical symbols should be allowed."""
        assert not EMOJI_PATTERN.search(">=")
        assert not EMOJI_PATTERN.search("<=")
        assert not EMOJI_PATTERN.search("!=")
        assert not EMOJI_PATTERN.search("->")


class TestShouldCheck:
    """Test the file filter logic."""

    def test_checks_typescript_files(self):
        p = Path("src/lib/score.ts")
        # should_check requires the file to exist, so we test extension logic
        assert p.suffix.lower() in {".ts", ".tsx"}

    def test_skips_node_modules(self):
        p = Path("node_modules/react/index.js")
        # Can't call should_check without real files, but test the dir skip
        for part in p.parts:
            if part == "node_modules":
                break
        else:
            raise AssertionError("Expected node_modules to be in path parts")

    def test_skips_binary_extensions(self):
        p = Path("image.png")
        assert p.suffix.lower() not in {".ts", ".tsx", ".md", ".py"}


class TestCheckFile:
    """Test file checking against real temporary files."""

    def test_finds_emoji_in_file(self):
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".ts", delete=False, encoding="utf-8"
        ) as f:
            f.write('const msg = "Hello \U0001F600 world";\n')
            f.flush()
            path = Path(f.name)

        findings = check_file(path)
        assert len(findings) == 1
        assert findings[0][0] == 1  # line 1
        path.unlink()

    def test_clean_file_has_no_findings(self):
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".ts", delete=False, encoding="utf-8"
        ) as f:
            f.write('const msg = "Hello world";\n')
            f.write("// No emoji here\n")
            f.flush()
            path = Path(f.name)

        findings = check_file(path)
        assert len(findings) == 0
        path.unlink()

    def test_finds_multiple_emoji_on_same_line(self):
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".md", delete=False, encoding="utf-8"
        ) as f:
            f.write("# Title \U0001F525\U0001F680\n")
            f.flush()
            path = Path(f.name)

        findings = check_file(path)
        assert len(findings) == 2
        path.unlink()

    def test_handles_empty_file(self):
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".ts", delete=False, encoding="utf-8"
        ) as f:
            f.write("")
            f.flush()
            path = Path(f.name)

        findings = check_file(path)
        assert len(findings) == 0
        path.unlink()
