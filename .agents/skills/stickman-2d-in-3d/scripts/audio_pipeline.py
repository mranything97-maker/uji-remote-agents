#!/usr/bin/env python3
"""
Voice-First Audio & Timing Pipeline for Stickman 2D-in-3D v2 (Three.js).

Generates:
1. Indonesian Voice-Over (VO) narration per sentence using edge-tts (id-ID-ArdiNeural / id-ID-GadisNeural)
   with exact word/segment timing locked BEFORE rendering video.
2. Synthesized soft cinematic ambient pad + gentle valley breeze bed (ducked under VO).
3. Synthesized crystal ignition & levitation SFX synced to the exact touch/explosion beat.
4. Mixed stereo master audio (WAV + AAC-ready) and timing.json driving 3D choreography + captions.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path
from typing import Any, Dict, List, Tuple

import edge_tts
import numpy as np

SAMPLE_RATE = 48000


DEFAULT_STORY_SCRIPT: List[Dict[str, Any]] = [
    {
        "id": "s1_discovery",
        "text": "Di lembah senja berkabut, sebuah kristal asing menyala di tengah jalan.",
        "pause_after": 0.45,
        "caption_chunks": [
            {"text": ["Di lembah senja berkabut,"], "color": "#FFFFFF", "weight": 0.42},
            {"text": ["kristal asing menyala", "di tengah jalan."], "color": "#FFD93D", "weight": 0.58},
        ],
    },
    {
        "id": "s2_friend",
        "text": "Terkejut, ia memanggil temannya untuk melihat cahaya misterius itu.",
        "pause_after": 0.45,
        "caption_chunks": [
            {"text": ["Terkejut, ia memanggil", "temannya mendekat."], "color": "#FFFFFF", "weight": 0.48},
            {"text": ['"Lihat cahaya', 'misterius ini!"'], "color": "#FFD93D", "weight": 0.52},
        ],
    },
    {
        "id": "s3_touch",
        "text": "Saat disentuh pelan, gelombang cahaya biru langsung meledak dari tanah.",
        "pause_after": 0.50,
        "caption_chunks": [
            {"text": ["Saat disentuh pelan..."], "color": "#FFFFFF", "weight": 0.38},
            {"text": ["Gelombang cahaya biru", "langsung meledak!"], "color": "#FFD93D", "weight": 0.62},
        ],
    },
    {
        "id": "s4_payoff",
        "text": "Kristal itu melayang menerangi seluruh lembah, dan misteri pun dimulai.",
        "pause_after": 0.65,
        "caption_chunks": [
            {"text": ["Kristal itu melayang", "menerangi seluruh lembah."], "color": "#FFFFFF", "weight": 0.62},
            {"text": ["Misteri baru dimulai."], "color": "#FFD93D", "weight": 0.38},
        ],
    },
]


def find_ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:
        raise RuntimeError("ffmpeg tidak ditemukan di PATH maupun imageio-ffmpeg") from exc


def decode_audio_to_float32_mono(path: Path, sample_rate: int = SAMPLE_RATE) -> np.ndarray:
    ffmpeg = find_ffmpeg()
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(path),
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "f32le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    return np.frombuffer(proc.stdout, dtype=np.float32).copy()


def trim_silence(audio: np.ndarray, threshold: float = 0.004, pad_samples: int = 1200) -> np.ndarray:
    if audio.size == 0:
        return audio
    idx = np.where(np.abs(audio) > threshold)[0]
    if idx.size == 0:
        return audio
    start = max(0, int(idx[0]) - pad_samples)
    end = min(audio.size, int(idx[-1]) + pad_samples)
    return audio[start:end]


async def synthesize_line_edge_tts(
    text: str,
    voice: str,
    rate: str,
    out_mp3: Path,
) -> List[Dict[str, Any]]:
    """Synthesize a single line via edge-tts and collect WordBoundary/SentenceBoundary offsets."""
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    boundaries: List[Dict[str, Any]] = []
    with open(out_mp3, "wb") as f:
        async for chunk in communicate.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype in ("WordBoundary", "SentenceBoundary"):
                boundaries.append(
                    {
                        "type": ctype,
                        "text": chunk.get("text", ""),
                        "offset": chunk.get("offset", 0) / 10_000_000.0,
                        "duration": chunk.get("duration", 0) / 10_000_000.0,
                    }
                )
    return boundaries


def synthesize_ambient_pad(duration: float, sr: int = SAMPLE_RATE) -> np.ndarray:
    """
    Generate a soft, warm, stereo cinematic ambient pad (D minor 9 -> Bb maj7 -> C sus4 -> D minor 9)
    with slow detuned harmonic oscillators, gentle low-pass smoothing, and subtle valley breeze.
    """
    n = int(math.ceil(duration * sr))
    t = np.arange(n, dtype=np.float64) / sr

    # Chord progression across the 18-20s story (Hz):
    # Act 0-1 (mystery dusk): D3, A3, E4, F4 (Dm9)
    # Act 2 (friend arrives): Bb2, F3, C4, D4 (Bbmaj9)
    # Act 3 (touch/build):    C3, G3, D4, E4 (Cadd9)
    # Act 4 (payoff glow):    D3, A3, D4, F#4 (D major open wonder!)
    chords = [
        (0.0, duration * 0.34, [146.83, 220.00, 329.63, 349.23]),
        (duration * 0.34, duration * 0.60, [116.54, 174.61, 261.63, 293.66]),
        (duration * 0.60, duration * 0.78, [130.81, 196.00, 293.66, 329.63]),
        (duration * 0.78, duration + 1.0, [146.83, 220.00, 293.66, 369.99, 440.00]),
    ]

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    # Smooth crossfaded chord layers
    fade = 1.6
    for c_idx, (c_start, c_end, freqs) in enumerate(chords):
        env = np.ones(n, dtype=np.float64)
        # Fade in
        if c_start > 0:
            fi_mask = (t >= c_start - fade * 0.5) & (t < c_start + fade * 0.5)
            env[t < c_start - fade * 0.5] = 0.0
            x = (t[fi_mask] - (c_start - fade * 0.5)) / fade
            env[fi_mask] = 0.5 - 0.5 * np.cos(np.pi * x)
        # Fade out
        if c_end < duration:
            fo_mask = (t >= c_end - fade * 0.5) & (t < c_end + fade * 0.5)
            env[t >= c_end + fade * 0.5] = 0.0
            x = (t[fo_mask] - (c_end - fade * 0.5)) / fade
            env[fo_mask] = 0.5 + 0.5 * np.cos(np.pi * x)

        # Gentle breathing LFO
        lfo_l = 0.85 + 0.15 * np.sin(2.0 * np.pi * 0.17 * t + c_idx * 0.9)
        lfo_r = 0.85 + 0.15 * np.sin(2.0 * np.pi * 0.19 * t + c_idx * 1.4 + 0.7)

        chord_l = np.zeros(n, dtype=np.float64)
        chord_r = np.zeros(n, dtype=np.float64)
        for j, f in enumerate(freqs):
            # Subtle warm detune between L/R for lush stereo width
            detune = 0.0025 * (1 + 0.3 * j)
            phase = j * 0.83
            # Fundamental + soft 2nd harmonic + faint 3rd harmonic
            w_l = (
                0.70 * np.sin(2.0 * np.pi * f * (1.0 - detune) * t + phase)
                + 0.22 * np.sin(2.0 * np.pi * (f * 2.0) * (1.0 - detune * 0.5) * t + phase)
                + 0.08 * np.sin(2.0 * np.pi * (f * 3.0) * t + phase * 1.3)
            )
            w_r = (
                0.70 * np.sin(2.0 * np.pi * f * (1.0 + detune) * t + phase + 0.4)
                + 0.22 * np.sin(2.0 * np.pi * (f * 2.0) * (1.0 + detune * 0.5) * t + phase + 0.4)
                + 0.08 * np.sin(2.0 * np.pi * (f * 3.0) * t + phase * 1.7)
            )
            weight = 1.0 / (1.0 + 0.18 * j)
            chord_l += weight * w_l
            chord_r += weight * w_r

        norm = max(1.0, len(freqs) * 0.75)
        left += (chord_l / norm) * env * lfo_l
        right += (chord_r / norm) * env * lfo_r

    # Deep warm sub drone (D2 = 73.42 Hz)
    sub = 0.18 * np.sin(2.0 * np.pi * 73.42 * t) * (0.8 + 0.2 * np.sin(2.0 * np.pi * 0.11 * t))
    left += sub
    right += sub

    # Very gentle filtered wind/atmosphere texture (deterministic seed)
    rng = np.random.default_rng(42)
    noise = rng.standard_normal(n)
    # 2-pass moving average lowpass to create soft dusk breeze
    kernel = np.ones(180, dtype=np.float64) / 180.0
    breeze = np.convolve(noise, kernel, mode="same")
    breeze = np.convolve(breeze, kernel, mode="same")
    breeze_env = 0.6 + 0.4 * np.sin(2.0 * np.pi * 0.13 * t + 0.5)
    left += breeze * breeze_env * 0.16
    right += np.roll(breeze, 900) * breeze_env * 0.16

    # Overall fade in (1.2s) and fade out (1.4s)
    master_env = np.ones(n, dtype=np.float64)
    fi_n = min(n, int(1.2 * sr))
    fo_n = min(n, int(1.4 * sr))
    master_env[:fi_n] *= np.linspace(0.0, 1.0, fi_n) ** 1.4
    master_env[-fo_n:] *= np.linspace(1.0, 0.0, fo_n) ** 1.5

    stereo = np.stack([left * master_env, right * master_env], axis=1)
    peak = np.max(np.abs(stereo)) + 1e-9
    return (stereo / peak * 0.26).astype(np.float32)


def synthesize_crystal_sfx(
    duration: float,
    touch_time: float,
    explode_time: float,
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """
    Synthesize crystal sound effects:
    - Subtle shimmer hum at touch_time
    - Crystalline bell burst + warm sub-bloom + rising sparkle arpeggio at explode_time
    """
    n = int(math.ceil(duration * sr))
    sfx_l = np.zeros(n, dtype=np.float64)
    sfx_r = np.zeros(n, dtype=np.float64)

    def add_tone(start_s: float, dur_s: float, freq: float, amp: float, pan: float = 0.0, attack: float = 0.015):
        i0 = int(start_s * sr)
        length = int(dur_s * sr)
        if i0 >= n or length <= 0:
            return
        i1 = min(n, i0 + length)
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        att_n = max(1, int(attack * sr))
        env = np.exp(-tt / max(0.12, dur_s * 0.33))
        if att_n < m:
            env[:att_n] *= np.linspace(0.0, 1.0, att_n)
        # Bell-like crystalline partial pair
        sig = (
            0.75 * np.sin(2.0 * np.pi * freq * tt)
            + 0.25 * np.sin(2.0 * np.pi * (freq * 2.003) * tt) * np.exp(-tt * 4.0)
        ) * env * amp
        gl = math.sqrt(0.5 * (1.0 - pan))
        gr = math.sqrt(0.5 * (1.0 + pan))
        sfx_l[i0:i1] += sig * gl
        sfx_r[i0:i1] += sig * gr

    # 1. Soft crystalline touch ping right at touch_time
    add_tone(touch_time, 1.2, 880.0, 0.14, pan=-0.15, attack=0.01)
    add_tone(touch_time + 0.06, 1.3, 1318.5, 0.11, pan=0.15, attack=0.01)

    # 2. Main crystal explosion bloom at explode_time: warm sub swell + airy whoosh + sparkle chord
    i0 = max(0, int((explode_time - 0.15) * sr))
    whoosh_len = int(2.6 * sr)
    i1 = min(n, i0 + whoosh_len)
    if i1 > i0:
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        # Warm sub drop/bloom (110 Hz -> 55 Hz)
        f_inst = 55.0 + 65.0 * np.exp(-tt * 2.2)
        phase = 2.0 * np.pi * np.cumsum(f_inst) / sr
        sub_env = np.minimum(1.0, tt / 0.12) * np.exp(-tt * 1.45)
        sub_bloom = 0.34 * np.sin(phase) * sub_env
        sfx_l[i0:i1] += sub_bloom
        sfx_r[i0:i1] += sub_bloom

        # Soft filtered shimmer burst
        rng = np.random.default_rng(777)
        wn = rng.standard_normal(m)
        k_fast = np.ones(18, dtype=np.float64) / 18.0
        k_slow = np.ones(90, dtype=np.float64) / 90.0
        shimmer = np.convolve(wn, k_fast, mode="same") - np.convolve(wn, k_slow, mode="same")
        w_env = np.minimum(1.0, tt / 0.18) * np.exp(-tt * 1.7)
        sfx_l[i0:i1] += shimmer * w_env * 0.22
        sfx_r[i0:i1] += np.roll(shimmer, 220) * w_env * 0.22

    # 3. Crystalline rising arpeggio sparkles (D major / Lydian wonder)
    sparkle_notes = [
        (0.00, 587.33, 0.22, -0.35),
        (0.08, 880.00, 0.20, 0.30),
        (0.18, 1174.66, 0.18, -0.25),
        (0.30, 1479.98, 0.16, 0.35),
        (0.45, 1760.00, 0.14, -0.20),
        (0.65, 2349.32, 0.10, 0.25),
        (0.95, 1479.98, 0.09, -0.30),
        (1.30, 1760.00, 0.08, 0.20),
    ]
    for dt, freq, amp, pan in sparkle_notes:
        add_tone(explode_time + dt, 2.2, freq, amp, pan=pan, attack=0.008)

    return np.stack([sfx_l, sfx_r], axis=1).astype(np.float32)


def write_wav_stereo_16bit(path: Path, stereo_f32: np.ndarray, sr: int = SAMPLE_RATE) -> None:
    clipped = np.clip(stereo_f32, -0.98, 0.98)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


async def build_audio_and_timing(
    out_dir: Path,
    voice: str = "id-ID-ArdiNeural",
    rate: str = "+4%",
    intro_hold: float = 2.0,
    script: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    lines = script if script is not None else DEFAULT_STORY_SCRIPT

    segments_info: List[Dict[str, Any]] = []
    vo_chunks: List[Tuple[float, np.ndarray]] = []
    captions: List[Dict[str, Any]] = []

    cursor = intro_hold
    for idx, item in enumerate(lines):
        mp3_path = out_dir / f"vo_{idx + 1}_{item['id']}.mp3"
        boundaries = await synthesize_line_edge_tts(item["text"], voice=voice, rate=rate, out_mp3=mp3_path)
        raw_audio = decode_audio_to_float32_mono(mp3_path, SAMPLE_RATE)
        trimmed = trim_silence(raw_audio, threshold=0.004, pad_samples=int(0.035 * SAMPLE_RATE))

        # Normalize per-line loudness smoothly so all sentences feel balanced
        rms = float(np.sqrt(np.mean(trimmed**2)) + 1e-9)
        target_rms = 0.20
        trimmed = trimmed * min(2.5, target_rms / rms)
        # Gentle soft-clip protection on voice peaks
        trimmed = np.tanh(trimmed * 1.15) / 1.15

        seg_dur = float(trimmed.size / SAMPLE_RATE)
        seg_start = cursor
        seg_end = seg_start + seg_dur

        vo_chunks.append((seg_start, trimmed))
        segments_info.append(
            {
                "id": item["id"],
                "text": item["text"],
                "start": round(seg_start, 3),
                "end": round(seg_end, 3),
                "duration": round(seg_dur, 3),
                "mp3": str(mp3_path),
                "boundaries": boundaries,
            }
        )

        # Build caption beats synced tightly to this VO segment's start & end!
        chunks = item.get("caption_chunks") or [{"text": [item["text"]], "color": "#FFFFFF", "weight": 1.0}]
        total_w = sum(c.get("weight", 1.0) for c in chunks)
        c_cur = seg_start
        for ci, ch in enumerate(chunks):
            ch_dur = seg_dur * (ch.get("weight", 1.0) / total_w)
            ch_end = seg_end if ci == len(chunks) - 1 else c_cur + ch_dur
            captions.append(
                {
                    "segment_id": item["id"],
                    "start": round(c_cur, 3),
                    "end": round(ch_end + (0.14 if ci == len(chunks) - 1 else -0.02), 3),
                    "lines": ch["text"],
                    "color": ch.get("color", "#FFFFFF"),
                }
            )
            c_cur = ch_end

        cursor = seg_end + float(item.get("pause_after", 0.45))

    # Clamp total duration nicely into 18.0 - 20.0s range if close
    total_duration = round(max(18.0, cursor), 3)
    if total_duration > 20.0:
        # Still keep all VO completely intact
        total_duration = round(cursor, 3)

    # Derive key 3D choreography landmarks directly from locked VO timings!
    s1 = segments_info[0]
    s2 = segments_info[1] if len(segments_info) > 1 else s1
    s3 = segments_info[2] if len(segments_info) > 2 else s2
    s4 = segments_info[3] if len(segments_info) > 3 else s3

    touch_time = round(s3["start"] + 0.35, 3)
    explode_time = round(s3["start"] + s3["duration"] * 0.42, 3)
    levitate_time = round(s4["start"], 3)

    # Mix final stereo track: VO (center, dominant) + Ambient Pad (ducked under VO) + Crystal SFX
    n_total = int(math.ceil(total_duration * SAMPLE_RATE))
    vo_track = np.zeros(n_total, dtype=np.float32)
    vo_activity = np.zeros(n_total, dtype=np.float32)

    for start_s, clip in vo_chunks:
        i0 = int(round(start_s * SAMPLE_RATE))
        i1 = min(n_total, i0 + clip.size)
        if i1 > i0:
            vo_track[i0:i1] += clip[: i1 - i0]
            # Mark voice presence window for smooth ducking
            pad_a = max(0, i0 - int(0.18 * SAMPLE_RATE))
            pad_b = min(n_total, i1 + int(0.24 * SAMPLE_RATE))
            vo_activity[pad_a:pad_b] = 1.0

    # Smooth ducking envelope (1.0 when silent, 0.42 when narrator is speaking)
    duck_kernel_len = int(0.32 * SAMPLE_RATE)
    duck_kernel = np.ones(duck_kernel_len, dtype=np.float32) / duck_kernel_len
    smooth_act = np.convolve(vo_activity, duck_kernel, mode="same")
    music_gain = 1.0 - 0.58 * np.clip(smooth_act, 0.0, 1.0)

    pad_stereo = synthesize_ambient_pad(total_duration, SAMPLE_RATE)[:n_total]
    sfx_stereo = synthesize_crystal_sfx(total_duration, touch_time, explode_time, SAMPLE_RATE)[:n_total]

    # Slightly boost music during grand payoff after VO ends
    mix = np.zeros((n_total, 2), dtype=np.float32)
    mix[:, 0] = vo_track * 0.92 + pad_stereo[:, 0] * music_gain * 0.58 + sfx_stereo[:, 0] * 0.72
    mix[:, 1] = vo_track * 0.92 + pad_stereo[:, 1] * music_gain * 0.58 + sfx_stereo[:, 1] * 0.72

    # Gentle transparent limiter so audio is punchy & never clips
    peak = float(np.max(np.abs(mix)) + 1e-9)
    if peak > 0.89:
        mix = mix * (0.89 / peak)

    wav_path = out_dir / "master_audio.wav"
    m4a_path = out_dir / "master_audio.m4a"
    write_wav_stereo_16bit(wav_path, mix, SAMPLE_RATE)

    # Encode AAC preview track via ffmpeg
    ffmpeg = find_ffmpeg()
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(wav_path),
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            str(SAMPLE_RATE),
            "-ac",
            "2",
            str(m4a_path),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=True,
    )

    timing = {
        "title": "CAHAYA DI LEMBAH",
        "subtitle": "Three.js 3D · 1080×1920",
        "badge": "SEGMENT ZERO · 2D-IN-3D v2",
        "voice": voice,
        "rate": rate,
        "fps": 30,
        "duration": total_duration,
        "intro_end": intro_hold,
        "landmarks": {
            "discovery_start": s1["start"],
            "discovery_end": s1["end"],
            "friend_start": s2["start"],
            "friend_end": s2["end"],
            "touch_start": s3["start"],
            "touch_time": touch_time,
            "explode_time": explode_time,
            "levitate_time": levitate_time,
            "payoff_end": s4["end"],
        },
        "segments": segments_info,
        "captions": captions,
        "audio_wav": str(wav_path),
        "audio_m4a": str(m4a_path),
    }

    timing_path = out_dir / "timing.json"
    with open(timing_path, "w", encoding="utf-8") as f:
        json.dump(timing, f, indent=2, ensure_ascii=False)

    return timing


def main() -> None:
    parser = argparse.ArgumentParser(description="Voice-First Audio + Timing generator (edge-tts + ambient pad + SFX)")
    parser.add_argument("--out-dir", type=Path, default=Path("renders/.tmp/audio"), help="Output directory")
    parser.add_argument("--voice", type=str, default="id-ID-ArdiNeural", help="edge-tts Indonesian voice")
    parser.add_argument("--rate", type=str, default="+4%", help="edge-tts speaking rate (e.g. +0%, +4%, +8%)")
    parser.add_argument("--intro-hold", type=float, default=2.0, help="Opening title card duration (seconds)")
    args = parser.parse_args()

    timing = asyncio.run(
        build_audio_and_timing(
            out_dir=args.out_dir,
            voice=args.voice,
            rate=args.rate,
            intro_hold=args.intro_hold,
        )
    )
    print(f"VO Voice     : {timing['voice']} (rate {timing['rate']})")
    print(f"Total Dur    : {timing['duration']:.3f}s")
    print(f"Landmarks    : {json.dumps(timing['landmarks'])}")
    for seg in timing["segments"]:
        print(f"  [{seg['start']:5.2f}s - {seg['end']:5.2f}s] ({seg['duration']:.2f}s) {seg['text']}")
    print(f"Audio WAV    : {timing['audio_wav']}")
    print(f"Audio M4A    : {timing['audio_m4a']}")
    print(f"Timing JSON  : {args.out_dir / 'timing.json'}")


if __name__ == "__main__":
    main()
