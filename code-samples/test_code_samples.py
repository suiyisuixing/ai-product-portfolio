import sqlite3
import unittest
import wave
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from classnote.audio_streaming import AudioStreamingEngine, PCMFormat
from classnote.note_links import parse_headings, parse_links, replace_link_targets
from classnote.scope import KnowledgeScopeChangedError, require_scope, scope_signature
from servetrace.rate_limit import SlidingWindowLimiter


class SlidingWindowTests(unittest.TestCase):
    def test_burst_counts_only_accepted_requests(self):
        limiter = SlidingWindowLimiter()
        with patch("servetrace.rate_limit.time.monotonic", return_value=10.0):
            hits = [limiter.check("bucket-a", 3, 60) for _ in range(5)]
            isolated = limiter.check("bucket-b", 3, 60)
        self.assertEqual([hit.allowed for hit in hits], [True, True, True, False, False])
        self.assertEqual([hit.count_in_window for hit in hits], [1, 2, 3, 3, 3])
        self.assertEqual([hit.remaining for hit in hits], [2, 1, 0, 0, 0])
        self.assertEqual(hits[-1].retry_after_s, 60)
        self.assertTrue(isolated.allowed)

    def test_expires_requests_strictly_before_cutoff(self):
        limiter = SlidingWindowLimiter()
        with patch("servetrace.rate_limit.time.monotonic", side_effect=[10.0, 15.0, 15.001]):
            self.assertTrue(limiter.check("bucket", 1, 5).allowed)
            self.assertFalse(limiter.check("bucket", 1, 5).allowed)
            self.assertTrue(limiter.check("bucket", 1, 5).allowed)


class AudioStreamingTests(unittest.TestCase):
    def test_wav_chunks_preserve_frames_and_timestamps(self):
        with TemporaryDirectory() as folder:
            chunks = []
            stream = AudioStreamingEngine(
                Path(folder), pcm_format=PCMFormat(sample_rate=100),
                chunk_seconds=5, on_chunk=chunks.append,
            )
            stream.start()
            pcm = b"\x01\x00" * 620
            stream.feed_pcm(pcm)
            self.assertEqual(stream.raw_path.read_bytes(), pcm)
            final = stream.stop()

            self.assertEqual(len(final), 1)
            self.assertEqual(
                [(item.sequence_id, item.timestamp_ms, item.duration_ms) for item in chunks],
                [(1, 0, 5000), (2, 5000, 1200)],
            )
            self.assertTrue(all(chunk.path.is_file() for chunk in chunks))
            self.assertEqual(list(stream.chunks_dir.glob("*.partial")), [])
            with wave.open(str(stream.audio_path), "rb") as audio:
                self.assertEqual(audio.getframerate(), 100)
                self.assertEqual(audio.readframes(620), pcm)

    def test_recover_raw_tail_from_interrupted_capture(self):
        with TemporaryDirectory() as folder:
            profile = PCMFormat(sample_rate=100)
            stream = AudioStreamingEngine(folder, pcm_format=profile, chunk_seconds=5)
            stream.start()
            committed = stream.feed_pcm(b"\x01\x00" * 620)[0]
            stream.interrupt()

            reopened = AudioStreamingEngine(folder, pcm_format=profile, chunk_seconds=5)
            recovered, = reopened.recover_uncommitted_chunks(
                committed_bytes=committed.byte_count,
                last_sequence_id=committed.sequence_id,
            )
            self.assertEqual(
                (recovered.sequence_id, recovered.timestamp_ms, recovered.byte_count),
                (2, 5000, 240),
            )
            with wave.open(str(reopened.finalize_audio()), "rb") as audio:
                self.assertEqual(audio.getnframes(), 620)


class NoteLinkTests(unittest.TestCase):
    def test_mask_preserves_unicode_spans_and_ignores_code(self):
        body = (
            r"中文 \[[逃逸]] `[[行内]]` [[真正#节|标签]] [链接](目录/中文.md)"
            + "\n```\n[[代码]]\n```\n    [[缩进代码]]\n"
        )
        links = parse_links(body)
        self.assertEqual(
            [(link.target, link.heading, link.label) for link in links],
            [("真正", "节", "标签"), ("目录/中文.md", "", "链接")],
        )
        self.assertEqual(body[links[0].target_start:links[0].target_end], "真正")
        self.assertEqual(
            replace_link_targets(body, [(links[0], "新页")]),
            body.replace("[[真正#", "[[新页#"),
        )

    def test_external_destinations_and_code_headings_stay_hidden(self):
        self.assertEqual(parse_links("[external](https://example.test/n.md)"), [])
        headings = parse_headings("# 中文\n# 中文\n~~~\n# 代码\n~~~\n")
        self.assertEqual([item["anchor"] for item in headings], ["中文", "中文-1"])


class ScopeDatabase:
    """SQLite adapter for the slice's transaction and query interface."""

    def __init__(self, connection):
        self.connection = connection

    @contextmanager
    def transaction(self):
        if self.connection.in_transaction:
            yield
            return
        with self.connection:
            self.connection.execute("BEGIN")
            yield

    def query_one(self, query, arguments):
        return self.connection.execute(query, arguments).fetchone()


class ScopeTests(unittest.TestCase):
    def test_captured_scope_checked_again_at_publication_boundary(self):
        with closing(sqlite3.connect(":memory:")) as connection:
            connection.row_factory = sqlite3.Row
            connection.executescript(
                "CREATE TABLE knowledge_scope_versions (knowledge_base_id TEXT, generation INT);"
                "INSERT INTO knowledge_scope_versions VALUES ('library', 1);"
                "CREATE TABLE publications (body TEXT);"
            )
            database = ScopeDatabase(connection)

            def get_library(kb_id, *, include_deleted):
                self.assertTrue(connection.in_transaction)
                self.assertEqual(kb_id, "library")
                self.assertFalse(include_deleted)
                return SimpleNamespace(course_id="course", active_build_id="build")

            def list_sources(kb_id, *, selected_only):
                self.assertTrue(connection.in_transaction)
                self.assertTrue(selected_only)
                return [
                    SimpleNamespace(id="b", source_sha256="digest-b"),
                    SimpleNamespace(id="a", source_sha256="digest-a"),
                ]

            context = SimpleNamespace(
                database=database,
                knowledge_bases=SimpleNamespace(get=get_library, list_sources=list_sources),
            )
            before = scope_signature(context, "library")
            self.assertEqual(before, (
                "course", "build", 1, (("a", "digest-a"), ("b", "digest-b")),
            ))
            require_scope(context, "library", before)
            with database.transaction():
                connection.execute("UPDATE knowledge_scope_versions SET generation=3")
            with self.assertRaises(KnowledgeScopeChangedError):
                with database.transaction():
                    require_scope(context, "library", before)
                    connection.execute("INSERT INTO publications VALUES ('old answer')")
            self.assertEqual(
                connection.execute("SELECT COUNT(*) FROM publications").fetchone()[0], 0,
            )

    def test_deleted_library_is_rejected(self):
        def not_found(*args, **kwargs):
            raise KeyError("library")

        with closing(sqlite3.connect(":memory:")) as connection:
            context = SimpleNamespace(
                database=ScopeDatabase(connection),
                knowledge_bases=SimpleNamespace(get=not_found),
            )
            with self.assertRaises(KnowledgeScopeChangedError):
                require_scope(context, "library", ("course", "build", 1, ()))


if __name__ == "__main__":
    unittest.main()
