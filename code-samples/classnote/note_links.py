"""A small, source-preserving Markdown link parser for local knowledge notes.

Offsets always address the original Markdown. Code, escaped delimiters, images,
and external destinations never become navigable knowledge-note links.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import unquote


@dataclass(frozen=True, slots=True)
class ParsedNoteLink:
    target: str
    heading: str
    label: str
    start_offset: int
    end_offset: int
    target_start: int
    target_end: int
    kind: str
    context: str = ""

    @property
    def start(self) -> int:
        return self.start_offset

    @property
    def end(self) -> int:
        return self.end_offset


def _escaped(text: str, offset: int) -> bool:
    count = 0
    while offset > 0 and text[offset - 1] == "\\":
        count += 1
        offset -= 1
    return bool(count % 2)


def _code_mask(text: str) -> bytearray:
    """Mask block and inline code without changing source offsets."""
    mask = bytearray(len(text))
    fence = ""
    offset = 0
    for line in text.splitlines(keepends=True):
        match = re.match(r" {0,3}(`{3,}|~{3,})", line)
        if fence:
            mask[offset : offset + len(line)] = b"\x01" * len(line)
            if match and match[1][0] == fence[0] and len(match[1]) >= len(fence):
                if not line[match.end() :].strip():
                    fence = ""
        elif match:
            fence = match[1]
            mask[offset : offset + len(line)] = b"\x01" * len(line)
        elif line.startswith(("    ", "\t")):
            mask[offset : offset + len(line)] = b"\x01" * len(line)
        offset += len(line)
    index = 0
    while index < len(text):
        if mask[index] or text[index] != "`" or _escaped(text, index):
            index += 1
            continue
        end = index
        while end < len(text) and text[end] == "`":
            end += 1
        delimiter = text[index:end]
        close = end
        while True:
            close = text.find(delimiter, close)
            if close < 0:
                break
            before = close > 0 and text[close - 1] == "`"
            after = close + len(delimiter) < len(text) and text[close + len(delimiter)] == "`"
            if not mask[close] and not before and not after:
                stop = close + len(delimiter)
                mask[index:stop] = b"\x01" * (stop - index)
                end = stop
                break
            close += len(delimiter)
        index = end
    return mask


def _internal_target(value: str, kind: str) -> tuple[str, str] | None:
    value = unquote(value.strip())
    if (
        not value
        or value.startswith(("/", "\\"))
        or "\\" in value
        or re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", value)
        or any(ord(character) < 32 for character in value)
    ):
        return None
    target, _, heading = value.partition("#")
    if kind == "markdown" and target and not target.casefold().endswith(".md"):
        return None
    return unicodedata.normalize("NFC", target), heading


def parse_links(
    markdown: str, *, include_sources: bool = False, include_images: bool = False
) -> list[ParsedNoteLink]:
    mask = _code_mask(markdown)
    links: list[ParsedNoteLink] = []
    index = 0
    length = len(markdown)
    while index < length:
        is_image = index > 0 and markdown[index - 1] == "!" and not _escaped(markdown, index - 1)
        if (
            mask[index]
            or markdown[index] != "["
            or _escaped(markdown, index)
            or (is_image and not include_images)
        ):
            index += 1
            continue
        start = index - 1 if is_image else index
        kind = "wiki" if markdown.startswith("[[", index) else "markdown"
        if kind == "wiki":
            close = markdown.find("]]", index + 2)
            if close < 0 or "\n" in markdown[index:close] or any(mask[index : close + 2]):
                index += 2
                continue
            inner = markdown[index + 2 : close]
            destination, _, label = inner.partition("|")
            raw = destination.strip()
            target_start = index + 2 + len(destination) - len(destination.lstrip())
            target_end = target_start + len(raw.split("#", 1)[0])
            end = close + 2
        else:
            close = index + 1
            depth = 1
            while close < length and depth:
                if not _escaped(markdown, close):
                    depth += (markdown[close] == "[") - (markdown[close] == "]")
                close += 1
            if depth or close >= length or markdown[close] != "(":
                index += 1
                continue
            label = markdown[index + 1 : close - 1]
            cursor = close + 1
            while cursor < length and markdown[cursor] in " \t":
                cursor += 1
            angle = cursor < length and markdown[cursor] == "<"
            cursor += int(angle)
            target_start = cursor
            nested = 0
            while cursor < length:
                character = markdown[cursor]
                if _escaped(markdown, cursor):
                    cursor += 1
                    continue
                if angle and character == ">":
                    break
                if not angle:
                    if character == "(":
                        nested += 1
                    elif character == ")":
                        if not nested:
                            break
                        nested -= 1
                    elif character.isspace() and not nested:
                        break
                cursor += 1
            raw = markdown[target_start:cursor]
            target_end = target_start + len(raw.split("#", 1)[0])
            if angle:
                if cursor >= length or markdown[cursor] != ">":
                    index += 1
                    continue
                cursor += 1
            # An optional quoted title belongs to the original token, not its target.
            tail = re.match(r"[ \t]*(?:(?:\"[^\"\n]*\"|'[^'\n]*')[ \t]*)?\)", markdown[cursor:])
            if tail is None:
                index += 1
                continue
            end = cursor + tail.end()
            if any(mask[start:end]):
                index = end
                continue
        if is_image:
            # Image syntax is recognized independently of path authorization.
            # Callers must still use read_note_attachment; a URL token is never
            # permission to fetch a remote or arbitrary local resource.
            parsed = (unquote(raw.strip()), "") if raw.strip() else None
            kind = "image"
            target_end = target_start + len(raw)
        elif include_sources and kind == "markdown" and raw.startswith("classnote-source:"):
            parsed = (raw, "")
            kind = "source"
            target_end = target_start + len(raw)
        else:
            parsed = _internal_target(raw, kind)
        if parsed is not None:
            target, heading = parsed
            line_start = markdown.rfind("\n", 0, start) + 1
            line_end = markdown.find("\n", end)
            if line_end < 0:
                line_end = length
            context = markdown[max(line_start, start - 100) : min(line_end, end + 140)]
            links.append(
                ParsedNoteLink(
                    target,
                    heading,
                    label or target,
                    start,
                    end,
                    target_start,
                    target_end,
                    kind,
                    context,
                )
            )
        index = end
    return links


def parse_images(markdown: str) -> list[ParsedNoteLink]:
    """Return image spans outside code and escaped text, without reading targets."""
    return [link for link in parse_links(markdown, include_images=True) if link.kind == "image"]


def replace_link_targets(markdown: str, replacements: list[tuple[ParsedNoteLink, str]]) -> str:
    """Replace only parsed target spans, preserving labels, headings and code."""
    for link, target in sorted(replacements, key=lambda item: item[0].target_start, reverse=True):
        markdown = markdown[: link.target_start] + target + markdown[link.target_end :]
    return markdown


def parse_headings(markdown: str) -> list[dict[str, object]]:
    mask = _code_mask(markdown)
    headings: list[dict[str, object]] = []
    counts: dict[str, int] = {}
    offset = 0
    for number, line in enumerate(markdown.splitlines(keepends=True), 1):
        match = re.match(r" {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)", line)
        if match and not mask[offset]:
            text = match[2].strip()
            anchor = re.sub(r"[^\w\- ]", "", text.casefold()).replace(" ", "-")
            occurrence = counts.get(anchor, 0)
            counts[anchor] = occurrence + 1
            headings.append(
                {
                    "level": len(match[1]),
                    "text": text,
                    "line": number,
                    "offset": offset,
                    "anchor": anchor + (f"-{occurrence}" if occurrence else ""),
                }
            )
        offset += len(line)
    return headings
