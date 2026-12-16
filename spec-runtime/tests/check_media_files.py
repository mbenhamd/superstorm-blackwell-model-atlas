#!/usr/bin/env python3
"""Opt-in, local media fixture check for Sillage's presentation contract.

The fixture is deliberately synthetic (test images and two distinct PCM signals).  It
is created only below a temporary directory and is never read from a URL or
from a user-provided path.  ALAC in MP4 is a convenient no-priming test codec;
it is not a recommendation for the production codec.

Run with Python 3.10+ and local ``ffmpeg``/``ffprobe``.  This file is not
imported by the normal test runner.
"""

from __future__ import annotations

import base64
import json
from fractions import Fraction
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path


WIDTH, HEIGHT = 1328, 1328
VIDEO_WIDTH, VIDEO_HEIGHT = 256, 144
# The witness intentionally uses 256x144; production's proposed geometry is
# 1344x768 and is not qualified by this low-cost host fixture.
FPS, VIDEO_FRAMES = 24, 192
SAMPLE_RATE, CHANNELS, AUDIO_SAMPLES = 32_000, 2, 256_000
MEDIA_SECONDS = 8


class CheckFailure(RuntimeError):
    """A fixture failed a validation, rather than a Python assertion."""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise CheckFailure(message)


def command(args: list[str], *, stdin: bytes | None = None) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(args, input=stdin, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, check=False)


def ffprobe(path: Path, *entries: str) -> dict:
    result = command(["ffprobe", "-v", "error", "-print_format", "json",
                      "-show_format", "-show_streams", *entries, str(path)])
    require(result.returncode == 0, f"ffprobe rejected {path.name}")
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise CheckFailure(f"invalid ffprobe JSON for {path.name}") from exc


def png_chunks(path: Path) -> list[tuple[bytes, bytes]]:
    data = path.read_bytes()
    require(data[:8] == b"\x89PNG\r\n\x1a\n", f"{path.name}: bad PNG signature")
    offset, chunks = 8, []
    while offset < len(data):
        require(offset + 12 <= len(data), f"{path.name}: truncated PNG chunk")
        length = struct.unpack(">I", data[offset:offset + 4])[0]
        end = offset + 12 + length
        require(end <= len(data), f"{path.name}: PNG payload truncated")
        kind = data[offset + 4:offset + 8]
        payload = data[offset + 8:offset + 8 + length]
        expected_crc = struct.unpack(">I", data[offset + 8 + length:end])[0]
        require(expected_crc == zlib.crc32(kind + payload) & 0xffffffff,
                f"{path.name}: PNG CRC mismatch in {kind.decode('latin1')}")
        chunks.append((kind, payload))
        offset = end
        if kind == b"IEND":
            require(payload == b"", f"{path.name}: nonempty IEND")
            require(offset == len(data), f"{path.name}: bytes after IEND")
            break
    require(chunks and chunks[-1][0] == b"IEND" and offset == len(data),
            f"{path.name}: missing IEND")
    return chunks


def validate_png(path: Path) -> None:
    chunks = png_chunks(path)
    require(chunks[0][0] == b"IHDR", f"{path.name}: IHDR is not first")
    ihdr = [payload for kind, payload in chunks if kind == b"IHDR"]
    require(len(ihdr) == 1 and len(ihdr[0]) == 13, f"{path.name}: malformed IHDR")
    width, height, depth, colour, compression, filtering, interlace = struct.unpack(">IIBBBBB", ihdr[0])
    require((width, height) == (WIDTH, HEIGHT), f"{path.name}: expected {WIDTH}x{HEIGHT}")
    require((depth, colour, compression, filtering, interlace) == (8, 2, 0, 0, 0),
            f"{path.name}: expected RGB8 PNG")
    info = ffprobe(path)
    streams = info.get("streams", [])
    require(len(streams) == 1 and streams[0].get("codec_type") == "video",
            f"{path.name}: not one video stream")
    require((streams[0].get("width"), streams[0].get("height"), streams[0].get("pix_fmt"))
            == (WIDTH, HEIGHT, "rgb24"), f"{path.name}: ffprobe pixel contract mismatch")
    decoded = command(["ffmpeg", "-v", "error", "-i", str(path), "-f", "rawvideo",
                       "-pix_fmt", "rgb24", "-"])
    require(decoded.returncode == 0 and len(decoded.stdout) == WIDTH * HEIGHT * 3,
            f"{path.name}: decoded RGB data is incomplete")


def validate_mp4(path: Path, *, frames: int = VIDEO_FRAMES,
                 samples: int = AUDIO_SAMPLES, channels: int = CHANNELS,
                 expected_audio: bytes | None = None) -> None:
    # Our fixture uses finite, 32-bit top-level boxes only.
    data = path.read_bytes()
    offset = 0
    while offset < len(data):
        require(offset + 8 <= len(data), f"{path.name}: incomplete MP4 box header")
        size = struct.unpack(">I", data[offset:offset + 4])[0]
        require(size >= 8 and offset + size <= len(data), f"{path.name}: incomplete MP4 box")
        offset += size
    require(offset == len(data), f"{path.name}: malformed MP4 box walk")
    info = ffprobe(path)
    streams = info.get("streams", [])
    video = [s for s in streams if s.get("codec_type") == "video"]
    audio = [s for s in streams if s.get("codec_type") == "audio"]
    require(len(video) == 1 and len(audio) == 1 and len(streams) == 2, f"{path.name}: expected video and audio tracks")
    v, a = video[0], audio[0]
    require((v.get("width"), v.get("height")) == (VIDEO_WIDTH, VIDEO_HEIGHT),
            f"{path.name}: unexpected video geometry")
    require(Fraction(v["avg_frame_rate"]) == FPS, f"{path.name}: expected 24 fps")
    require(int(a.get("sample_rate", 0)) == SAMPLE_RATE and int(a.get("channels", 0)) == channels
            and a.get("channel_layout") == "stereo", f"{path.name}: unexpected audio format")
    require(all(int(track["start_pts"]) == 0 for track in (v, a)), f"{path.name}: shifted track start")

    # Validate the actual decoded frame/sample timeline, in stream time-base
    # ticks.  No -r/-t/-ar/-ac normalization is used by these decode calls.
    frame_info = ffprobe(path, "-select_streams", "v:0", "-show_frames")
    video_frames = frame_info.get("frames", [])
    require(len(video_frames) == frames, f"{path.name}: frame metadata count mismatch")
    video_tb = Fraction(v["time_base"])
    for index, frame in enumerate(video_frames):
        pts = frame.get("pts")
        require(pts is not None, f"{path.name}: frame {index} has no PTS")
        require(Fraction(int(pts)) * video_tb == Fraction(index, FPS),
                f"{path.name}: frame {index} has a presentation-time drift")
        duration = frame.get("duration", frame.get("pkt_duration"))
        require(duration is not None and Fraction(int(duration)) * video_tb == Fraction(1, FPS),
                f"{path.name}: frame {index} has an incorrect duration")
    audio_info = ffprobe(path, "-select_streams", "a:0", "-show_frames")
    audio_frames = audio_info.get("frames", [])
    audio_tb = Fraction(a["time_base"])
    cursor = Fraction(0)
    total_samples = 0
    for index, frame in enumerate(audio_frames):
        pts = frame.get("pts")
        count = int(frame.get("nb_samples", 0))
        require(pts is not None and count > 0, f"{path.name}: invalid audio frame {index}")
        require(Fraction(int(pts)) * audio_tb == cursor,
                f"{path.name}: audio frame {index} has a coverage gap/overlap")
        cursor += Fraction(count, SAMPLE_RATE)
        total_samples += count
    require(total_samples == samples and cursor == Fraction(samples, SAMPLE_RATE),
            f"{path.name}: audio frame coverage is not exact")

    require(all(Fraction(int(t["duration_ts"])) * Fraction(t["time_base"]) == MEDIA_SECONDS
                for t in (v, a)), f"{path.name}: unexpected stream duration")

    decoded_video = command(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:v:0",
                             "-fps_mode", "passthrough",
                             "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    require(decoded_video.returncode == 0 and
            len(decoded_video.stdout) == frames * VIDEO_WIDTH * VIDEO_HEIGHT * 3,
            f"{path.name}: decoded presentation timeline is not {frames} frames")
    decoded_audio = command(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0",
                             "-f", "s16le", "-"])
    require(decoded_audio.returncode == 0 and
            len(decoded_audio.stdout) == samples * channels * 2,
            f"{path.name}: decoded audio is not {samples} samples/channel")
    if expected_audio is not None:
        require(decoded_audio.stdout == expected_audio, f"{path.name}: decoded PCM content changed")


def make_fixture(directory: Path) -> tuple[Path, Path, bytes]:
    png, movie = directory / "signal.png", directory / "signal.mp4"
    pcm = bytearray()
    for index in range(AUDIO_SAMPLES):
        left = (index * 97) % 60001 - 30000
        right = (index * 193 + 12345) % 60013 - 30006
        pcm.extend(struct.pack("<hh", left, right))
    pcm_path = directory / "signal.pcm"
    pcm_path.write_bytes(pcm)
    result = command(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                      f"color=c=0x336699:s={WIDTH}x{HEIGHT}", "-frames:v", "1",
                      "-pix_fmt", "rgb24", str(png)])
    require(result.returncode == 0, "could not generate PNG fixture")
    result = command(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                      f"testsrc2=size={VIDEO_WIDTH}x{VIDEO_HEIGHT}:rate={FPS}:duration={MEDIA_SECONDS}",
                      "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", str(CHANNELS), "-i", str(pcm_path),
                      "-map", "0:v:0", "-map", "1:a:0", "-c:v", "mpeg4", "-q:v", "4",
                      "-c:a", "alac", "-ar", str(SAMPLE_RATE), "-ac", str(CHANNELS),
                      "-shortest", str(movie)])
    require(result.returncode == 0, "could not generate MP4 fixture")
    return png, movie, bytes(pcm)


def make_entropy_png(directory: Path) -> Path:
    """Make a deterministic RGB8 PNG without source media or a network call."""
    path = directory / "entropy.png"
    generator = random.Random(0x51_11_A6E)
    raw = bytearray()
    for _ in range(HEIGHT):
        raw.append(0)  # PNG filter byte
        raw.extend(generator.randbytes(WIDTH * 3))
    ihdr = struct.pack(">IIBBBBB", WIDTH, HEIGHT, 8, 2, 0, 0, 0)
    def chunk(kind: bytes, payload: bytes) -> bytes:
        return (struct.pack(">I", len(payload)) + kind + payload +
                struct.pack(">I", zlib.crc32(kind + payload) & 0xffffffff))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) +
                     chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))
    require(path.stat().st_size > WIDTH * HEIGHT * 3,
            "entropy PNG did not exceed the raw RGB byte threshold")
    return path


def check_delivery_envelope(path: Path) -> None:
    """One exact synthetic PNG response. No assumption about a live proxy's limits."""
    raw = path.read_bytes()
    encoded = base64.b64encode(raw)
    payload = json.dumps({"data": [{"b64_json": encoded.decode("ascii")}]},
                         separators=(",", ":")).encode("utf-8")
    require(len(encoded) == 4 * ((len(raw) + 2) // 3), "base64 length")
    require(len(payload) == len(encoded) + 26, "minimal response framing")
    returned = json.loads(payload)["data"][0]["b64_json"]
    require(base64.b64decode(returned, validate=True) == raw, "payload changed in transit")
    print(f"INFO  RGB8={WIDTH*HEIGHT*3} PNG={len(raw)} base64={len(encoded)} "
          f"minimal_json={len(payload)} bytes, zlib={zlib.ZLIB_RUNTIME_VERSION}")


def main() -> int:
    if sys.version_info < (3, 10):
        print("SKIP  check_media_files.py requires Python 3.10+")
        return 0
    if shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None:
        print("SKIP  check_media_files.py requires local ffmpeg and ffprobe")
        return 0
    with tempfile.TemporaryDirectory(prefix="sillage-media-") as temp:
        root = Path(temp)
        rejected = []

        def reject(path: Path, label: str, *reasons: str) -> None:
            try:
                if path.suffix == ".png":
                    validate_png(path)
                else:
                    validate_mp4(path, expected_audio=expected_pcm)
            except CheckFailure as exc:
                # A tool failure or unrelated check cannot count as detecting this defect.
                require(any(reason in str(exc) for reason in reasons),
                        f"wrong reason for {label}: {exc}")
                rejected.append(label)
                return
            raise CheckFailure(f"negative control accepted: {label}")

        png, movie, expected_pcm = make_fixture(root)
        validate_png(png)
        validate_mp4(movie, expected_audio=expected_pcm)
        entropy_png = make_entropy_png(root)
        validate_png(entropy_png)
        check_delivery_envelope(entropy_png)

        wrong_png = root / "wrong-size.png"
        result = command(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                          "color=c=red:s=1327x1328", "-frames:v", "1", str(wrong_png)])
        require(result.returncode == 0, "could not make wrong-size control")
        reject(wrong_png, "wrong PNG dimensions", "expected 1328x1328")
        truncated_png = root / "truncated.png"
        truncated_png.write_bytes(png.read_bytes()[:-20])
        reject(truncated_png, "truncated PNG", "PNG payload truncated", "truncated PNG chunk")
        bad_crc = root / "bad-crc.png"
        payload = bytearray(png.read_bytes())
        payload[29] ^= 1  # First byte of the IHDR CRC.
        bad_crc.write_bytes(payload)
        reject(bad_crc, "wrong header CRC", "PNG CRC mismatch in IHDR")
        trailing_png = root / "trailing.png"
        trailing_png.write_bytes(png.read_bytes() + b"junk")
        reject(trailing_png, "PNG bytes after IEND", "bytes after IEND")
        nonempty_iend = root / "nonempty-iend.png"
        payload = png.read_bytes()
        iend = payload.rfind(b"IEND")
        altered = (payload[:iend - 4] + struct.pack(">I", 1) + b"IENDx" +
                   struct.pack(">I", zlib.crc32(b"IENDx") & 0xffffffff))
        nonempty_iend.write_bytes(altered)
        reject(nonempty_iend, "nonempty IEND", "nonempty IEND")

        video_only = root / "video-only.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0:v:0",
                          "-c", "copy", str(video_only)])
        require(result.returncode == 0, "could not make missing-audio control")
        reject(video_only, "missing audio track", "expected video and audio tracks")
        mono = root / "mono.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0",
                          "-c:v", "copy", "-c:a", "alac", "-ac", "1", str(mono)])
        require(result.returncode == 0, "could not make mono control")
        reject(mono, "mono audio", "unexpected audio format")
        short_video = root / "short-video.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0:v:0",
                          "-frames:v", str(VIDEO_FRAMES - 1), "-map", "0:a:0", "-c:v", "mpeg4", "-c:a", "alac",
                          str(short_video)])
        require(result.returncode == 0, "could not make missing-final-frame control")
        reject(short_video, "missing final image", "frame metadata count mismatch")
        drift = root / "interior-drift.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie),
                          "-vf", "settb=1/24000,setpts=N*1000+100*eq(N\\,48)", "-map", "0:v:0",
                          "-map", "0:a:0", "-fps_mode", "passthrough", "-enc_time_base:v", "1:24000",
                          "-video_track_timescale", "24000", "-c:v", "mpeg4", "-q:v", "4", "-c:a", "copy",
                          str(drift)])
        require(result.returncode == 0, "could not make interior timing-drift control")
        reject(drift, "interior video timing drift", "incorrect duration", "presentation-time drift")
        short_audio = root / "short-audio.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0",
                          "-c:v", "copy", "-c:a", "alac", "-af", f"atrim=end_sample={AUDIO_SAMPLES - 1}",
                          str(short_audio)])
        require(result.returncode == 0, "could not make truncated-audio control")
        reject(short_audio, "truncated audio", "audio frame coverage is not exact")
        incomplete = root / "incomplete.mp4"
        incomplete.write_bytes(movie.read_bytes()[:-128])
        reject(incomplete, "incomplete MP4 container", "incomplete MP4 box")
        incomplete_box = root / "incomplete-box.mp4"
        incomplete_box.write_bytes(movie.read_bytes() + struct.pack(">I4s", 100, b"free") + b"x")
        reject(incomplete_box, "incomplete top-level free box", "incomplete MP4 box")
        audio_gap = root / "audio-gap.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0:v:0",
                          "-map", "0:a:0", "-c:v", "copy", "-af",
                          "asetpts='PTS+100*eq(N,65536)'",
                          "-c:a", "alac", "-enc_time_base:a", f"1:{SAMPLE_RATE}", str(audio_gap)])
        require(result.returncode == 0, "could not make audio-gap control")
        reject(audio_gap, "interior audio timing gap", "coverage gap/overlap")
        shifted = root / "shifted.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-itsoffset", "0.25", "-i", str(movie),
                          "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", str(shifted)])
        require(result.returncode == 0, "could not make shifted-track control")
        reject(shifted, "shifted track with nominal duration", "shifted track start")
        swapped = root / "swapped.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0",
                          "-c:v", "copy", "-af", "pan=stereo|c0=c1|c1=c0", "-c:a", "alac", str(swapped)])
        require(result.returncode == 0, "could not make channel-swap control")
        reject(swapped, "swapped channels", "decoded PCM content changed")
        double_mono = root / "double-mono.mp4"
        result = command(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0",
                          "-c:v", "copy", "-af", "pan=stereo|c0=c0|c1=c0", "-c:a", "alac", str(double_mono)])
        require(result.returncode == 0, "could not make double-mono control")
        reject(double_mono, "double mono", "decoded PCM content changed")
    print("PASS  synthetic PNG RGB8, 192-frame MP4 timeline, 256000 stereo samples/channel, "
          f"decoded-data checks, and {len(rejected)} negative controls")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except CheckFailure as exc:
        print(f"FAIL  {exc}", file=sys.stderr)
        raise SystemExit(1)
