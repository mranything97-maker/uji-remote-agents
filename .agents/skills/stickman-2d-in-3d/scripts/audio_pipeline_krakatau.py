#!/usr/bin/env python3
"""
Voice-First Audio & Timing Pipeline for "KRAKATAU 1883" (Stickman 2D-in-3D v2.6).

Features:
1. Reads 13 fixed Indonesian historical narration segments from pre-recorded VO files
   (vo/seg01.wav .. vo/seg13.wav) when present, with automatic fallback to edge-tts
   (id-ID-ArdiNeural) for any missing segment.
2. Applies the exact same silence-trimming, RMS loudness normalization + soft saturation,
   and inter-segment pause pattern as audio_pipeline.py.
3. Locks all 13 exact historical landmarks (asap_awal .. penutup), per-segment VO-synced
   captions, and historical fact-card overlay windows into timing.json BEFORE video render.
4. Synthesizes solemn multi-act documentary ambient pad (auto-ducked under VO) + bespoke
   historical SFX (volcanic rumble, 1883 explosion boom, atmospheric shockwave sweeps,
   ocean tsunami surge, serene memorial shimmer, Anak Krakatau emergence) and mixes
   master_audio.wav (48 kHz 16-bit stereo) + master_audio.m4a (192 kbps AAC).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Any, Dict, List, Tuple

import edge_tts
import numpy as np

SAMPLE_RATE = 48000


# NASKAH FIX (13 segmen — JANGAN DIUBAH SATU KATA PUN!)
KRAKATAU_SEGMENTS: List[Dict[str, Any]] = [
    {
        "num": 1,
        "id": "seg01_asap_awal",
        "landmark": "asap_awal",
        "speaker": "narrator",
        "text": "Selat Sunda, Mei 1883. Asap tipis mulai membubung dari puncak Gunung Krakatau.",
        "pause_after": 0.42,
        "fact_card": {
            "primary": "Mei 1883",
            "secondary": "Aktivitas awal tercatat 20 Mei 1883",
            "accent": "#F5A623",
        },
        "caption_chunks": [
            {"text": ["Selat Sunda, Mei 1883."], "color": "#FFD93D", "weight": 0.36},
            {"text": ["Asap tipis mulai membubung", "dari puncak Gunung Krakatau."], "color": "#FFFFFF", "weight": 0.64},
        ],
    },
    {
        "num": 2,
        "id": "seg02_ancaman",
        "landmark": "ancaman",
        "speaker": "narrator",
        "text": "Tidak ada yang menyangka, gunung di tengah laut itu menyimpan bencana terbesar dalam ingatan manusia.",
        "pause_after": 0.45,
        "fact_card": None,
        "caption_chunks": [
            {"text": ["Tidak ada yang menyangka,"], "color": "#FFFFFF", "weight": 0.36},
            {"text": ["gunung di tengah laut itu menyimpan", "bencana terbesar dalam ingatan manusia."], "color": "#FFB870", "weight": 0.64},
        ],
    },
    {
        "num": 3,
        "id": "seg03_ledakan",
        "landmark": "ledakan",
        "speaker": "narrator",
        "text": "Puncaknya meledak pada pagi 27 Agustus 1883, pukul sepuluh lewat dua menit.",
        "pause_after": 0.38,
        "fact_card": {
            "primary": "27 Agustus 1883 · 10:02",
            "secondary": "VEI 6",
            "accent": "#FF5E3A",
        },
        "caption_chunks": [
            {"text": ["Puncaknya meledak pada pagi", "27 Agustus 1883,"], "color": "#FF8B5E", "weight": 0.58},
            {"text": ["pukul sepuluh lewat dua menit."], "color": "#FFD93D", "weight": 0.42},
        ],
    },
    {
        "num": 4,
        "id": "seg04_energi",
        "landmark": "energi",
        "speaker": "narrator",
        "text": "Ledakannya setara dua ratus megaton TNT, lebih dari sepuluh ribu kali bom Hiroshima.",
        "pause_after": 0.38,
        "fact_card": {
            "primary": "200 megaton TNT",
            "secondary": None,
            "accent": "#FF7A3D",
        },
        "caption_chunks": [
            {"text": ["Ledakannya setara", "dua ratus megaton TNT,"], "color": "#FFD93D", "weight": 0.48},
            {"text": ["lebih dari sepuluh ribu kali", "bom Hiroshima."], "color": "#FFFFFF", "weight": 0.52},
        ],
    },
    {
        "num": 5,
        "id": "seg05_dentuman",
        "landmark": "dentuman",
        "speaker": "narrator",
        "text": "Dentumannya terdengar hingga sekitar empat ribu delapan ratus kilometer jauhnya, suara terkeras yang pernah tercatat.",
        "pause_after": 0.42,
        "fact_card": {
            "primary": "Terdengar ±4.800 km",
            "secondary": None,
            "accent": "#7AD9FF",
        },
        "caption_chunks": [
            {"text": ["Dentumannya terdengar hingga sekitar", "empat ribu delapan ratus kilometer jauhnya,"], "color": "#FFFFFF", "weight": 0.58},
            {"text": ["suara terkeras yang pernah tercatat."], "color": "#7AF5FF", "weight": 0.42},
        ],
    },
    {
        "num": 6,
        "id": "seg06_tsunami",
        "landmark": "tsunami",
        "speaker": "narrator",
        "text": "Dua pertiga pulau runtuh ke dasar laut, memicu tsunami setinggi hingga empat puluh meter.",
        "pause_after": 0.40,
        "fact_card": {
            "primary": "Tsunami hingga 40 m",
            "secondary": None,
            "accent": "#4CC3FF",
        },
        "caption_chunks": [
            {"text": ["Dua pertiga pulau runtuh", "ke dasar laut,"], "color": "#FFFFFF", "weight": 0.46},
            {"text": ["memicu tsunami setinggi", "hingga empat puluh meter."], "color": "#7AF5FF", "weight": 0.54},
        ],
    },
    {
        "num": 7,
        "id": "seg07_pesisir",
        "landmark": "pesisir",
        "speaker": "narrator",
        "text": "Ombak raksasa itu melahap ratusan desa di pesisir Banten dan Lampung.",
        "pause_after": 0.45,
        "fact_card": {
            "primary": "165 desa hancur · 132 rusak berat",
            "secondary": None,
            "accent": "#64B5F6",
        },
        "caption_chunks": [
            {"text": ["Ombak raksasa itu melahap", "ratusan desa"], "color": "#FFFFFF", "weight": 0.50},
            {"text": ["di pesisir Banten dan Lampung."], "color": "#FFD93D", "weight": 0.50},
        ],
    },
    {
        "num": 8,
        "id": "seg08_korban",
        "landmark": "korban",
        "speaker": "narrator",
        "text": "Lebih dari tiga puluh enam ribu jiwa melayang, sebagian besar diterjang laut.",
        "pause_after": 0.65,
        "fact_card": {
            "primary": "36.417 jiwa (catatan resmi)",
            "secondary": None,
            "accent": "#F7C873",
        },
        "caption_chunks": [
            {"text": ["Lebih dari tiga puluh enam ribu", "jiwa melayang,"], "color": "#FFE0A3", "weight": 0.54},
            {"text": ["sebagian besar diterjang laut."], "color": "#FFFFFF", "weight": 0.46},
        ],
    },
    {
        "num": 9,
        "id": "seg09_abu_global",
        "landmark": "abu_global",
        "speaker": "narrator",
        "text": "Abu vulkanik membubung setinggi delapan puluh kilometer, menyelimuti langit dan menurunkan suhu bumi selama bertahun-tahun.",
        "pause_after": 0.42,
        "fact_card": {
            "primary": "Kolom abu ±80 km",
            "secondary": None,
            "accent": "#C7CDD8",
        },
        "caption_chunks": [
            {"text": ["Abu vulkanik membubung setinggi", "delapan puluh kilometer,"], "color": "#FFFFFF", "weight": 0.48},
            {"text": ["menyelimuti langit dan menurunkan", "suhu bumi selama bertahun-tahun."], "color": "#D4E4FF", "weight": 0.52},
        ],
    },
    {
        "num": 10,
        "id": "seg10_gelombang_kejut",
        "landmark": "gelombang_kejut",
        "speaker": "narrator",
        "text": "Gelombang kejut atmosfernya mengelilingi bola bumi setidaknya tujuh kali.",
        "pause_after": 0.42,
        "fact_card": {
            "primary": "Gelombang kejut ≥7× mengelilingi bumi",
            "secondary": None,
            "accent": "#7AE7FF",
        },
        "caption_chunks": [
            {"text": ["Gelombang kejut atmosfernya"], "color": "#FFFFFF", "weight": 0.40},
            {"text": ["mengelilingi bola bumi", "setidaknya tujuh kali."], "color": "#7AF5FF", "weight": 0.60},
        ],
    },
    {
        "num": 11,
        "id": "seg11_senja_merah",
        "landmark": "senja_merah",
        "speaker": "narrator",
        "text": "Di belahan dunia lain, debu vulkanik melukis langit senja menjadi merah darah selama berbulan-bulan.",
        "pause_after": 0.48,
        "fact_card": None,
        "caption_chunks": [
            {"text": ["Di belahan dunia lain, debu vulkanik"], "color": "#FFFFFF", "weight": 0.44},
            {"text": ["melukis langit senja menjadi", "merah darah selama berbulan-bulan."], "color": "#FF8E7A", "weight": 0.56},
        ],
    },
    {
        "num": 12,
        "id": "seg12_anak_krakatau",
        "landmark": "anak_krakatau",
        "speaker": "narrator",
        "text": "Puluhan tahun kemudian, dari kaldera yang sunyi itu lahirlah Anak Krakatau.",
        "pause_after": 0.45,
        "fact_card": {
            "primary": "1927",
            "secondary": "Anak Krakatau muncul",
            "accent": "#FF8C42",
        },
        "caption_chunks": [
            {"text": ["Puluhan tahun kemudian,", "dari kaldera yang sunyi itu"], "color": "#FFFFFF", "weight": 0.56},
            {"text": ["lahirlah Anak Krakatau."], "color": "#FFD93D", "weight": 0.44},
        ],
    },
    {
        "num": 13,
        "id": "seg13_penutup",
        "landmark": "penutup",
        "speaker": "narrator",
        "text": "Gunung itu hancur dalam hitungan jam, tetapi gaungnya masih mengelilingi bumi hingga hari ini. Menurutmu, bisakah bencana sebesar ini terjadi lagi?",
        "pause_after": 0.90,
        "fact_card": None,
        "closing_card": {
            "label": "REFLEKSI SEJARAH · KRAKATAU 1883",
            "question": "Menurutmu, bisakah bencana sebesar ini terjadi lagi?",
        },
        "caption_chunks": [
            {"text": ["Gunung itu hancur dalam hitungan jam,", "tetapi gaungnya masih mengelilingi bumi."], "color": "#FFFFFF", "weight": 0.55},
            {"text": ["Menurutmu, bisakah bencana", "sebesar ini terjadi lagi?"], "color": "#FFD93D", "weight": 0.45},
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


def trim_silence(audio: np.ndarray, threshold: float = 0.004, pad_samples: int = 1680) -> np.ndarray:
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
    pitch: str = "+0Hz",
) -> List[Dict[str, Any]]:
    """Synthesize a single line via edge-tts and collect WordBoundary/SentenceBoundary offsets."""
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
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


def synthesize_krakatau_ambient_pad(
    duration: float,
    landmarks: Dict[str, float],
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """
    Solemn historical documentary stereo ambient pad evolving across the 1883 Krakatau arc:
    calm sea mystery -> foreboding tension -> cataclysmic low drone -> reverent elegy ->
    global dusk atmosphere -> quiet rebirth of Anak Krakatau.
    """
    n = int(math.ceil(duration * sr))
    t = np.arange(n, dtype=np.float64) / sr

    t_ledakan = landmarks.get("ledakan", duration * 0.18)
    t_korban = landmarks.get("korban", duration * 0.56)
    t_abu = landmarks.get("abu_global", duration * 0.64)
    t_anak = landmarks.get("anak_krakatau", duration * 0.85)

    chords = [
        # Calm Sunda Strait + foreboding smoke (Dm9 / Am)
        (0.0, t_ledakan, [110.00, 146.83, 220.00, 261.63, 329.63]),
        # Eruption, energy, blast, tsunami, coast (dark tense D5 / Bb5 / C)
        (t_ledakan, t_korban, [73.42, 110.00, 146.83, 174.61, 233.08]),
        # Memorial silence & lanterns (solemn reverent Fmaj7 / Dm)
        (t_korban, t_abu, [146.83, 174.61, 220.00, 293.66, 349.23]),
        # Global ash, shockwaves, blood-red twilight (haunting Em9 / Cmaj7)
        (t_abu, t_anak, [123.47, 164.81, 246.94, 293.66, 392.00]),
        # Anak Krakatau & reflective closing (warm open Dsus2 / A)
        (t_anak, duration + 1.0, [110.00, 146.83, 220.00, 293.66, 329.63]),
    ]

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    fade = 2.4
    for c_idx, (c_start, c_end, freqs) in enumerate(chords):
        env = np.ones(n, dtype=np.float64)
        if c_start > 0:
            fi_mask = (t >= c_start - fade * 0.5) & (t < c_start + fade * 0.5)
            env[t < c_start - fade * 0.5] = 0.0
            x = (t[fi_mask] - (c_start - fade * 0.5)) / fade
            env[fi_mask] = 0.5 - 0.5 * np.cos(np.pi * x)
        if c_end < duration:
            fo_mask = (t >= c_end - fade * 0.5) & (t < c_end + fade * 0.5)
            env[t >= c_end + fade * 0.5] = 0.0
            x = (t[fo_mask] - (c_end - fade * 0.5)) / fade
            env[fo_mask] = 0.5 + 0.5 * np.cos(np.pi * x)

        lfo_l = 0.88 + 0.12 * np.sin(2.0 * np.pi * 0.14 * t + c_idx * 0.8)
        lfo_r = 0.88 + 0.12 * np.sin(2.0 * np.pi * 0.16 * t + c_idx * 1.3 + 0.6)

        chord_l = np.zeros(n, dtype=np.float64)
        chord_r = np.zeros(n, dtype=np.float64)
        for j, f in enumerate(freqs):
            detune = 0.0020 * (1 + 0.25 * j)
            phase = j * 0.77
            w_l = (
                0.74 * np.sin(2.0 * np.pi * f * (1.0 - detune) * t + phase)
                + 0.20 * np.sin(2.0 * np.pi * (f * 2.0) * (1.0 - detune * 0.5) * t + phase)
                + 0.06 * np.sin(2.0 * np.pi * (f * 3.0) * t + phase * 1.2)
            )
            w_r = (
                0.74 * np.sin(2.0 * np.pi * f * (1.0 + detune) * t + phase + 0.35)
                + 0.20 * np.sin(2.0 * np.pi * (f * 2.0) * (1.0 + detune * 0.5) * t + phase + 0.35)
                + 0.06 * np.sin(2.0 * np.pi * (f * 3.0) * t + phase * 1.6)
            )
            weight = 1.0 / (1.0 + 0.22 * j)
            chord_l += weight * w_l
            chord_r += weight * w_r

        norm = max(1.0, len(freqs) * 0.82)
        left += (chord_l / norm) * env * lfo_l
        right += (chord_r / norm) * env * lfo_r

    # Deep volcanic earth sub-drone (D2 = 73.42 Hz)
    sub = 0.14 * np.sin(2.0 * np.pi * 73.42 * t) * (0.80 + 0.20 * np.sin(2.0 * np.pi * 0.09 * t))
    left += sub
    right += sub

    # Gentle Sunda Strait sea wash bed
    rng = np.random.default_rng(1883)
    noise = rng.standard_normal(n)
    kernel = np.ones(240, dtype=np.float64) / 240.0
    sea = np.convolve(noise, kernel, mode="same")
    sea = np.convolve(sea, kernel, mode="same")
    sea_env = 0.55 + 0.45 * np.sin(2.0 * np.pi * 0.11 * t + 0.3)
    left += sea * sea_env * 0.12
    right += np.roll(sea, 1100) * sea_env * 0.12

    master_env = np.ones(n, dtype=np.float64)
    fi_n = min(n, int(0.8 * sr))
    fo_n = min(n, int(1.8 * sr))
    master_env[:fi_n] *= np.linspace(0.0, 1.0, fi_n) ** 1.3
    master_env[-fo_n:] *= np.linspace(1.0, 0.0, fo_n) ** 1.5

    stereo = np.stack([left * master_env, right * master_env], axis=1)
    peak = np.max(np.abs(stereo)) + 1e-9
    return (stereo / peak * 0.26).astype(np.float32)


def synthesize_krakatau_sfx(
    duration: float,
    landmarks: Dict[str, float],
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """Synthesize documentary SFX synced to the 13 Krakatau landmarks."""
    n = int(math.ceil(duration * sr))
    sfx_l = np.zeros(n, dtype=np.float64)
    sfx_r = np.zeros(n, dtype=np.float64)

    def add_tone(start_s: float, dur_s: float, freq: float, amp: float, pan: float = 0.0, attack: float = 0.02):
        i0 = int(start_s * sr)
        length = int(dur_s * sr)
        if i0 >= n or length <= 0 or i0 < 0:
            return
        i1 = min(n, i0 + length)
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        att_n = max(1, int(attack * sr))
        env = np.exp(-tt / max(0.10, dur_s * 0.36))
        if att_n < m:
            env[:att_n] *= np.linspace(0.0, 1.0, att_n)
        sig = (
            0.78 * np.sin(2.0 * np.pi * freq * tt)
            + 0.16 * np.sin(2.0 * np.pi * (freq * 2.0) * tt) * np.exp(-tt * 3.5)
        ) * env * amp
        sfx_l[i0:i1] += sig * math.sqrt(0.5 * (1.0 - pan))
        sfx_r[i0:i1] += sig * math.sqrt(0.5 * (1.0 + pan))

    def add_rumble(start_s: float, dur_s: float, amp: float, seed: int, f_hi: float = 95.0, f_lo: float = 34.0):
        i0 = max(0, int(start_s * sr))
        i1 = min(n, i0 + int(dur_s * sr))
        if i1 <= i0:
            return
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        rng = np.random.default_rng(seed)
        wn = rng.standard_normal(m)
        k_deep = np.ones(260, dtype=np.float64) / 260.0
        k_mid = np.ones(64, dtype=np.float64) / 64.0
        low = np.convolve(wn, k_deep, mode="same")
        mid = np.convolve(wn, k_mid, mode="same") - low
        f_inst = f_lo + (f_hi - f_lo) * np.exp(-tt * 1.4)
        sub_boom = np.sin(2.0 * np.pi * np.cumsum(f_inst) / sr)
        env = np.minimum(1.0, tt / 0.14) * np.exp(-tt * (1.9 / max(0.8, dur_s)))
        sig_l = (low * 0.65 + mid * 0.25 + sub_boom * 0.45) * env * amp
        sig_r = (np.roll(low, 420) * 0.65 + np.roll(mid, 240) * 0.25 + sub_boom * 0.45) * env * amp
        sfx_l[i0:i1] += sig_l
        sfx_r[i0:i1] += sig_r

    # 1. Foreboding low rumble at ancaman
    add_rumble(landmarks.get("ancaman", 5.0), 3.6, 0.24, seed=101, f_hi=65.0, f_lo=36.0)

    # 2. Cataclysmic eruption blast at ledakan
    t_ledakan = landmarks.get("ledakan", 10.0)
    add_rumble(t_ledakan + 0.15, 4.5, 0.62, seed=1883, f_hi=128.0, f_lo=30.0)

    # 3. Energy shockwave pulse at energi & dentuman
    add_rumble(landmarks.get("energi", 15.0), 2.8, 0.34, seed=202, f_hi=105.0, f_lo=42.0)
    add_rumble(landmarks.get("dentuman", 20.0), 3.4, 0.42, seed=303, f_hi=88.0, f_lo=32.0)

    # 4. Ocean tsunami wall surge across tsunami + pesisir
    t_tsunami = landmarks.get("tsunami", 25.0)
    t_korban = landmarks.get("korban", 36.0)
    surge_dur = max(2.5, (t_korban - 0.3) - t_tsunami)
    i0 = max(0, int(t_tsunami * sr))
    i1 = min(n, i0 + int(surge_dur * sr))
    if i1 > i0:
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        rng = np.random.default_rng(404)
        wn = rng.standard_normal(m)
        k_fast = np.ones(28, dtype=np.float64) / 28.0
        k_slow = np.ones(220, dtype=np.float64) / 220.0
        roar = np.convolve(wn, k_fast, mode="same") - np.convolve(wn, k_slow, mode="same")
        deep = np.convolve(wn, k_slow, mode="same")
        ramp_in = np.clip(tt / 1.2, 0.0, 1.0) ** 1.3
        ramp_out = np.clip((surge_dur - tt) / 0.9, 0.0, 1.0) ** 1.5
        env = ramp_in * ramp_out * (0.75 + 0.25 * np.sin(2.0 * np.pi * 0.35 * tt))
        sfx_l[i0:i1] += (roar * 0.42 + deep * 0.60) * env * 0.46
        sfx_r[i0:i1] += (np.roll(roar, 510) * 0.42 + np.roll(deep, 720) * 0.60) * env * 0.46

    # 5. Reverent memorial soft chimes at korban
    add_tone(t_korban + 0.25, 2.8, 293.66, 0.12, pan=-0.18, attack=0.06)
    add_tone(t_korban + 0.95, 2.8, 440.00, 0.10, pan=0.18, attack=0.06)

    # 6. Atmospheric pressure wave pulses around globe (gelombang_kejut)
    t_gel = landmarks.get("gelombang_kejut", 48.0)
    for k in range(4):
        add_tone(t_gel + k * 0.72, 1.4, 220.0 + k * 55.0, 0.09, pan=-0.25 + k * 0.16, attack=0.04)

    # 7. Anak Krakatau volcanic emergence soft swell
    t_anak = landmarks.get("anak_krakatau", 58.0)
    add_rumble(t_anak, 2.6, 0.22, seed=1927, f_hi=72.0, f_lo=38.0)
    add_tone(t_anak + 0.6, 3.0, 329.63, 0.10, pan=0.0, attack=0.08)

    return np.stack([sfx_l, sfx_r], axis=1).astype(np.float32)


def write_wav_stereo_16bit(path: Path, stereo_f32: np.ndarray, sr: int = SAMPLE_RATE) -> None:
    clipped = np.clip(stereo_f32, -0.98, 0.98)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


async def build_krakatau_audio_and_timing(
    out_dir: Path,
    vo_dir: Path = Path("vo"),
    voice: str = "id-ID-ArdiNeural",
    rate: str = "+4%",
    intro_hold: float = 0.45,
) -> Dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)

    segments_info: List[Dict[str, Any]] = []
    vo_chunks: List[Tuple[float, np.ndarray]] = []
    captions: List[Dict[str, Any]] = []
    fact_cards: List[Dict[str, Any]] = []
    landmarks: Dict[str, float] = {}
    closing_card: Dict[str, Any] | None = None

    cursor = intro_hold
    for item in KRAKATAU_SEGMENTS:
        num = item["num"]
        wav_candidate = vo_dir / f"seg{num:02d}.wav"
        mp3_candidate = vo_dir / f"seg{num:02d}.mp3"

        boundaries: List[Dict[str, Any]] = []
        if wav_candidate.exists():
            src_path = wav_candidate
            source_kind = "local_wav"
        elif mp3_candidate.exists():
            src_path = mp3_candidate
            source_kind = "local_mp3"
        else:
            src_path = out_dir / f"vo_{num:02d}_{item['landmark']}.mp3"
            source_kind = "edge_tts"
            boundaries = await synthesize_line_edge_tts(
                item["text"],
                voice=voice,
                rate=rate,
                out_mp3=src_path,
                pitch="+0Hz",
            )

        raw_audio = decode_audio_to_float32_mono(src_path, SAMPLE_RATE)
        trimmed = trim_silence(raw_audio, threshold=0.004, pad_samples=int(0.035 * SAMPLE_RATE))

        # Normalize per-segment loudness smoothly (same RMS/tanh pattern as audio_pipeline.py)
        rms = float(np.sqrt(np.mean(trimmed**2)) + 1e-9)
        target_rms = 0.21
        trimmed = trimmed * min(2.6, target_rms / rms)
        trimmed = np.tanh(trimmed * 1.15) / 1.15

        seg_dur = float(trimmed.size / SAMPLE_RATE)
        seg_start = cursor
        seg_end = seg_start + seg_dur

        vo_chunks.append((seg_start, trimmed))
        landmarks[item["landmark"]] = round(seg_start, 3)

        segments_info.append(
            {
                "num": num,
                "id": item["id"],
                "landmark": item["landmark"],
                "speaker": item.get("speaker", "narrator"),
                "text": item["text"],
                "start": round(seg_start, 3),
                "end": round(seg_end, 3),
                "duration": round(seg_dur, 3),
                "source": source_kind,
                "audio_file": str(src_path),
                "boundaries": boundaries,
            }
        )

        # Register fact card overlay synced to this segment
        if item.get("fact_card"):
            fc = item["fact_card"]
            fact_cards.append(
                {
                    "segment_num": num,
                    "landmark": item["landmark"],
                    "start": round(seg_start, 3),
                    "end": round(seg_end + min(0.28, float(item.get("pause_after", 0.40)) * 0.65), 3),
                    "primary": fc["primary"],
                    "secondary": fc.get("secondary"),
                    "accent": fc.get("accent", "#FFD93D"),
                }
            )

        if item.get("closing_card"):
            cc = item["closing_card"]
            closing_card = {
                "start": round(seg_start + seg_dur * 0.42, 3),
                "end": round(seg_end + float(item.get("pause_after", 0.90)), 3),
                "label": cc["label"],
                "question": cc["question"],
            }

        # Build VO-synced captions per segment: max 3 words per page, distributed
        # proportionally by character length inside [seg_start, seg_end] (verbatim word order).
        raw_words = item["text"].strip().split()
        sentences: List[List[str]] = []
        cur_sent: List[str] = []
        for w in raw_words:
            cur_sent.append(w)
            if w.endswith((".", "?", "!")):
                sentences.append(cur_sent)
                cur_sent = []
        if cur_sent:
            sentences.append(cur_sent)

        pages: List[str] = []
        max_words = 3
        for sent in sentences:
            n_w = len(sent)
            wi = 0
            while wi < n_w:
                rem = n_w - wi
                if rem == max_words + 1 and max_words >= 3:
                    pages.append(" ".join(sent[wi : wi + 2]))
                    pages.append(" ".join(sent[wi + 2 : wi + 4]))
                    wi += 4
                else:
                    take = min(max_words, rem)
                    pages.append(" ".join(sent[wi : wi + take]))
                    wi += take

        # Preserve segment accent colors from original chunk metadata by midpoint fraction
        style_chunks = item.get("caption_chunks") or [{"color": "#FFFFFF", "weight": 1.0}]
        style_total_w = sum(c.get("weight", 1.0) for c in style_chunks)

        def pick_page_color(frac: float) -> str:
            acc = 0.0
            for sc in style_chunks:
                acc += sc.get("weight", 1.0) / style_total_w
                if frac <= acc + 1e-6:
                    return sc.get("color", "#FFFFFF")
            return style_chunks[-1].get("color", "#FFFFFF")

        page_weights = [max(1, len(p)) for p in pages]
        total_chars = sum(page_weights)
        c_cur = seg_start
        for pi, (page_text, pw) in enumerate(zip(pages, page_weights)):
            is_last = pi == len(pages) - 1
            ch_end = seg_end if is_last else c_cur + seg_dur * (pw / total_chars)
            mid_frac = ((0.5 * (c_cur + ch_end)) - seg_start) / max(1e-6, seg_dur)
            captions.append(
                {
                    "segment_id": item["id"],
                    "landmark": item["landmark"],
                    "speaker": item.get("speaker", "narrator"),
                    "page": pi + 1,
                    "page_count": len(pages),
                    "start": round(c_cur, 3),
                    "end": round(ch_end, 3),
                    "lines": [page_text],
                    "color": pick_page_color(mid_frac),
                    "is_segment_last": is_last,
                }
            )
            c_cur = ch_end

        cursor = seg_end + float(item.get("pause_after", 0.42))

    total_duration = round(cursor, 3)

    # Mix final stereo track: VO (dominant center) + Ambient Pad (auto-ducked) + Documentary SFX
    n_total = int(math.ceil(total_duration * SAMPLE_RATE))
    vo_track = np.zeros(n_total, dtype=np.float32)
    vo_activity = np.zeros(n_total, dtype=np.float32)

    for start_s, clip in vo_chunks:
        i0 = int(round(start_s * SAMPLE_RATE))
        i1 = min(n_total, i0 + clip.size)
        if i1 > i0:
            vo_track[i0:i1] += clip[: i1 - i0]
            pad_a = max(0, i0 - int(0.16 * SAMPLE_RATE))
            pad_b = min(n_total, i1 + int(0.22 * SAMPLE_RATE))
            vo_activity[pad_a:pad_b] = 1.0

    # Smooth auto-ducking envelope (1.0 when silent, 0.38 during VO)
    duck_kernel_len = int(0.30 * SAMPLE_RATE)
    duck_kernel = np.ones(duck_kernel_len, dtype=np.float32) / duck_kernel_len
    smooth_act = np.convolve(vo_activity, duck_kernel, mode="same")
    music_gain = 1.0 - 0.62 * np.clip(smooth_act, 0.0, 1.0)
    sfx_duck = 1.0 - 0.28 * np.clip(smooth_act, 0.0, 1.0)

    pad_stereo = synthesize_krakatau_ambient_pad(total_duration, landmarks, sr=SAMPLE_RATE)[:n_total]
    sfx_stereo = synthesize_krakatau_sfx(total_duration, landmarks, sr=SAMPLE_RATE)[:n_total]

    mix = np.zeros((n_total, 2), dtype=np.float32)
    mix[:, 0] = vo_track * 0.94 + pad_stereo[:, 0] * music_gain * 0.54 + sfx_stereo[:, 0] * sfx_duck * 0.70
    mix[:, 1] = vo_track * 0.94 + pad_stereo[:, 1] * music_gain * 0.54 + sfx_stereo[:, 1] * sfx_duck * 0.70

    peak = float(np.max(np.abs(mix)) + 1e-9)
    if peak > 0.89:
        mix = mix * (0.89 / peak)

    wav_path = out_dir / "master_audio.wav"
    m4a_path = out_dir / "master_audio.m4a"
    write_wav_stereo_16bit(wav_path, mix, SAMPLE_RATE)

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

    word_count = sum(len(s["text"].split()) for s in segments_info)

    timing = {
        "story": "krakatau",
        "title": "KRAKATAU 1883",
        "subtitle": "Peristiwa Sejarah · Selat Sunda",
        "badge": "PERISTIWA SEJARAH · 2D-IN-3D",
        "voice": voice,
        "rate": rate,
        "vo_dir": str(vo_dir),
        "fps": 30,
        "duration": total_duration,
        "word_count": word_count,
        "intro_end": 1.75,
        "landmarks": landmarks,
        "speaking_windows": [],
        "fact_cards": fact_cards,
        "closing_card": closing_card,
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
    parser = argparse.ArgumentParser(
        description="Voice-First Audio & Timing Pipeline for Krakatau 1883 (local vo/seg01..13.wav + edge-tts fallback)"
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("renders/.tmp/audio_krakatau"),
        help="Output directory for master_audio.wav, master_audio.m4a, and timing.json",
    )
    parser.add_argument(
        "--vo-dir",
        type=Path,
        default=Path("vo"),
        help="Directory containing optional pre-recorded seg01.wav..seg13.wav",
    )
    parser.add_argument("--voice", type=str, default="id-ID-ArdiNeural", help="Fallback edge-tts voice")
    parser.add_argument("--rate", type=str, default="+4%", help="Fallback edge-tts speaking rate")
    parser.add_argument("--intro-hold", type=float, default=0.45, help="Initial lead-in before seg01 (seconds)")
    args = parser.parse_args()

    timing = asyncio.run(
        build_krakatau_audio_and_timing(
            out_dir=args.out_dir,
            vo_dir=args.vo_dir,
            voice=args.voice,
            rate=args.rate,
            intro_hold=args.intro_hold,
        )
    )
    print(f"Story        : {timing['story']} ({timing['word_count']} words, {len(timing['segments'])} segments)")
    print(f"VO Voice     : {timing['voice']} (rate {timing['rate']}, vo-dir: {timing['vo_dir']})")
    print(f"Total Dur    : {timing['duration']:.3f}s")
    print(f"Landmarks    : {json.dumps(timing['landmarks'], indent=2)}")
    for seg in timing["segments"]:
        print(
            f"  [{seg['start']:5.2f}s - {seg['end']:5.2f}s] ({seg['duration']:.2f}s) "
            f"[{seg['landmark']:15s}] ({seg['source']}) {seg['text']}"
        )
    print(f"Fact Cards   : {len(timing['fact_cards'])} cards")
    print(f"Audio WAV    : {timing['audio_wav']}")
    print(f"Audio M4A    : {timing['audio_m4a']}")
    print(f"Timing JSON  : {args.out_dir / 'timing.json'}")


if __name__ == "__main__":
    main()
