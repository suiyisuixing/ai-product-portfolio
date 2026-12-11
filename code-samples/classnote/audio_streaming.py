"""Crash-tolerant PCM capture and bounded WAV chunk generation.

The Qt microphone adapter feeds normalized signed 16-bit mono PCM here.  This
module deliberately has no UI dependency so the exact classroom data path can
be exercised in long-session and recovery tests.
"""

from __future__ import annotations

import os
import threading
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Callable


@dataclass(frozen=True, slots=True)
class PCMFormat:
    sample_rate: int = 16_000
    channels: int = 1
    sample_width: int = 2

    @property
    def bytes_per_second(self) -> int:
        return self.sample_rate * self.channels * self.sample_width


@dataclass(frozen=True, slots=True)
class AudioChunkPayload:
    sequence_id: int
    path: Path
    timestamp_ms: int
    duration_ms: int
    byte_count: int


@dataclass(frozen=True, slots=True)
class PerformanceProfile:
    name: str
    chunk_seconds: int
    notes_interval_seconds: int
    context_seconds: int
    preferred_model: str


PERFORMANCE_PROFILES = {
    "battery_saver": PerformanceProfile("battery_saver", 15, 300, 900, "tiny"),
    "balanced": PerformanceProfile("balanced", 10, 180, 720, "base"),
    "quality": PerformanceProfile("quality", 5, 120, 600, "small"),
    # Preserve the former settings value while migrating the visible option to Quality.
    "fast": PerformanceProfile("quality", 5, 120, 600, "small"),
}


def performance_profile(name: str) -> PerformanceProfile:
    return PERFORMANCE_PROFILES.get(name, PERFORMANCE_PROFILES["balanced"])


class AudioStreamingEngine:
    """Write every PCM read immediately, and emit atomic 5-15 second chunks."""

    def __init__(
        self,
        root: Path | str,
        *,
        pcm_format: PCMFormat | None = None,
        chunk_seconds: int = 10,
        on_chunk: Callable[[AudioChunkPayload], None] | None = None,
    ) -> None:
        self.root = Path(root).expanduser().resolve()
        self.format = pcm_format or PCMFormat()
        self.chunk_seconds = min(15, max(5, int(chunk_seconds)))
        self.on_chunk = on_chunk
        self.raw_path = self.root / "session.pcm"
        self.audio_path = self.root / "lecture.wav"
        self.chunks_dir = self.root / "chunks"
        self._bytes_per_chunk = self.format.bytes_per_second * self.chunk_seconds
        self._buffer = bytearray()
        self._sequence_id = 0
        self._emitted_bytes = 0
        self._raw_file: BinaryIO | None = None
        self._state = "stopped"
        self._lock = threading.RLock()

    @property
    def state(self) -> str:
        return self._state

    @property
    def elapsed_ms(self) -> int:
        with self._lock:
            total = self._emitted_bytes + len(self._buffer)
            return round(total / self.format.bytes_per_second * 1000)

    def start(self, *, append: bool = False) -> None:
        with self._lock:
            if self._state != "stopped":
                raise RuntimeError("Audio stream is already active")
            self.chunks_dir.mkdir(parents=True, exist_ok=True)
            if not append:
                self.raw_path.unlink(missing_ok=True)
                self.audio_path.unlink(missing_ok=True)
                for existing in self.chunks_dir.glob("chunk-*.wav"):
                    existing.unlink(missing_ok=True)
                self._sequence_id = 0
                self._emitted_bytes = 0
            else:
                existing = sorted(self.chunks_dir.glob("chunk-*.wav"))
                self._sequence_id = len(existing)
                self._emitted_bytes = self.raw_path.stat().st_size if self.raw_path.exists() else 0
            self._buffer.clear()
            self._raw_file = self.raw_path.open("ab", buffering=0)
            self._state = "recording"

    def pause(self) -> None:
        with self._lock:
            if self._state == "recording":
                self._state = "paused"

    def resume(self) -> None:
        with self._lock:
            if self._state != "paused":
                raise RuntimeError("Only a paused stream can resume")
            self._state = "recording"

    def feed_pcm(self, data: bytes | bytearray | memoryview) -> list[AudioChunkPayload]:
        payload = bytes(data)
        if not payload:
            return []
        emitted: list[AudioChunkPayload] = []
        with self._lock:
            if self._state == "paused":
                return []
            if self._state != "recording" or self._raw_file is None:
                raise RuntimeError("Audio stream is not recording")
            frame_size = self.format.channels * self.format.sample_width
            usable = len(payload) - len(payload) % frame_size
            if not usable:
                return []
            payload = payload[:usable]
            self._raw_file.write(payload)
            self._buffer.extend(payload)
            while len(self._buffer) >= self._bytes_per_chunk:
                chunk = bytes(self._buffer[: self._bytes_per_chunk])
                del self._buffer[: self._bytes_per_chunk]
                emitted.append(self._write_chunk(chunk))
        self._notify(emitted)
        return emitted

    def checkpoint(self) -> None:
        with self._lock:
            if self._raw_file is not None:
                self._raw_file.flush()
                os.fsync(self._raw_file.fileno())

    def stop(self) -> list[AudioChunkPayload]:
        emitted: list[AudioChunkPayload] = []
        with self._lock:
            if self._state == "stopped":
                return []
            if self._buffer:
                emitted.append(self._write_chunk(bytes(self._buffer)))
                self._buffer.clear()
            if self._raw_file is not None:
                self._raw_file.flush()
                os.fsync(self._raw_file.fileno())
                self._raw_file.close()
                self._raw_file = None
            self._state = "stopped"
            self.finalize_audio()
        self._notify(emitted)
        return emitted

    def interrupt(self) -> None:
        """Close file descriptors without flushing a partial chunk or ending the session.

        The append-only raw file already contains that tail. Recovery converts
        it into a normal chunk on the next launch.
        """
        with self._lock:
            if self._raw_file is not None:
                self._raw_file.flush()
                os.fsync(self._raw_file.fileno())
                self._raw_file.close()
                self._raw_file = None
            self._buffer.clear()
            self._state = "stopped"

    def recover_uncommitted_chunks(
        self, *, committed_bytes: int, last_sequence_id: int
    ) -> list[AudioChunkPayload]:
        """Materialize any raw PCM tail left by an interrupted process."""
        if not self.raw_path.is_file():
            return []
        raw_size = self.raw_path.stat().st_size
        offset = min(max(0, int(committed_bytes)), raw_size)
        self._emitted_bytes = offset
        self._sequence_id = max(0, int(last_sequence_id))
        emitted: list[AudioChunkPayload] = []
        with self.raw_path.open("rb") as source:
            source.seek(offset)
            while block := source.read(self._bytes_per_chunk):
                emitted.append(self._write_chunk(block))
        self._notify(emitted)
        return emitted

    def finalize_audio(self) -> Path:
        """Build a standard WAV from the append-only raw recovery stream."""
        if not self.raw_path.is_file() and self.audio_path.is_file():
            return self.audio_path
        if not self.raw_path.is_file() and not list(self.chunks_dir.glob("chunk-*.wav")):
            raise FileNotFoundError("AUDIO_SOURCE_MISSING")
        self.root.mkdir(parents=True, exist_ok=True)
        temporary = self.audio_path.with_suffix(".wav.partial")
        with wave.open(str(temporary), "wb") as output:
            output.setnchannels(self.format.channels)
            output.setsampwidth(self.format.sample_width)
            output.setframerate(self.format.sample_rate)
            if self.raw_path.is_file():
                with self.raw_path.open("rb") as source:
                    while block := source.read(1024 * 1024):
                        output.writeframesraw(block)
            else:
                for chunk in sorted(self.chunks_dir.glob("chunk-*.wav")):
                    with wave.open(str(chunk), "rb") as source:
                        if (
                            source.getframerate(),
                            source.getnchannels(),
                            source.getsampwidth(),
                        ) != (
                            self.format.sample_rate,
                            self.format.channels,
                            self.format.sample_width,
                        ):
                            raise ValueError("CHUNK_FORMAT_MISMATCH")
                        output.writeframesraw(source.readframes(source.getnframes()))
        self._publish_audio(temporary, self.audio_path)
        return self.audio_path

    def _write_chunk(self, pcm: bytes) -> AudioChunkPayload:
        self._sequence_id += 1
        timestamp_ms = round(self._emitted_bytes / self.format.bytes_per_second * 1000)
        duration_ms = round(len(pcm) / self.format.bytes_per_second * 1000)
        path = self.chunks_dir / f"chunk-{self._sequence_id:06d}.wav"
        temporary = path.with_suffix(".wav.partial")
        with wave.open(str(temporary), "wb") as output:
            output.setnchannels(self.format.channels)
            output.setsampwidth(self.format.sample_width)
            output.setframerate(self.format.sample_rate)
            output.writeframes(pcm)
        self._publish_audio(temporary, path)
        self._emitted_bytes += len(pcm)
        return AudioChunkPayload(
            sequence_id=self._sequence_id,
            path=path,
            timestamp_ms=timestamp_ms,
            duration_ms=duration_ms,
            byte_count=len(pcm),
        )

    @staticmethod
    def _publish_audio(temporary: Path, target: Path) -> None:
        with temporary.open("rb") as stream:
            os.fsync(stream.fileno())
        temporary.replace(target)
        directory = os.open(target.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    def _notify(self, chunks: list[AudioChunkPayload]) -> None:
        if self.on_chunk is None:
            return
        for chunk in chunks:
            self.on_chunk(chunk)
