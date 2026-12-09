#!/usr/bin/env python3
"""
Voice-First Audio & Timing Pipeline for Stickman 2D-in-3D v2+ (Three.js).

Generates:
1. Indonesian Voice-Over (VO) narration + character dialog using edge-tts
   with exact segment timing locked BEFORE rendering video.
2. Multi-act cinematic ambient pad (auto-ducked smoothly under VO).
3. Key-moment SFX synced to locked landmarks:
   - Hook crystal sudden ignition flash
   - Rhythmic crystal response pulses during cautious approach
   - Swirling howling valley wind storm during escalation
   - Radiant crystal explosion bloom + ascending sparkle arpeggio
   - Cascading chimes as the trail of light illuminates the path home
4. Mixed stereo master audio (48 kHz WAV + AAC M4A) and timing.json driving 3D choreography,
   lip-sync speaking windows, and VO-synced captions.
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


SHORT_STORY_SCRIPT: List[Dict[str, Any]] = [
    {
        "id": "s1_discovery",
        "speaker": "narrator",
        "text": "Di lembah senja berkabut, sebuah kristal asing menyala di tengah jalan.",
        "pause_after": 0.45,
        "caption_chunks": [
            {"text": ["Di lembah senja berkabut,"], "color": "#FFFFFF", "weight": 0.42},
            {"text": ["kristal asing menyala", "di tengah jalan."], "color": "#FFD93D", "weight": 0.58},
        ],
    },
    {
        "id": "s2_friend",
        "speaker": "narrator",
        "text": "Terkejut, ia memanggil temannya untuk melihat cahaya misterius itu.",
        "pause_after": 0.45,
        "caption_chunks": [
            {"text": ["Terkejut, ia memanggil", "temannya mendekat."], "color": "#FFFFFF", "weight": 0.48},
            {"text": ['"Lihat cahaya', 'misterius ini!"'], "color": "#FFD93D", "weight": 0.52, "speaker": "A"},
        ],
    },
    {
        "id": "s3_touch",
        "speaker": "narrator",
        "text": "Saat disentuh pelan, gelombang cahaya biru langsung meledak dari tanah.",
        "pause_after": 0.50,
        "caption_chunks": [
            {"text": ["Saat disentuh pelan..."], "color": "#FFFFFF", "weight": 0.38},
            {"text": ["Gelombang cahaya biru", "langsung meledak!"], "color": "#FFD93D", "weight": 0.62},
        ],
    },
    {
        "id": "s4_payoff",
        "speaker": "narrator",
        "text": "Kristal itu melayang menerangi seluruh lembah, dan misteri pun dimulai.",
        "pause_after": 0.65,
        "caption_chunks": [
            {"text": ["Kristal itu melayang", "menerangi seluruh lembah."], "color": "#FFFFFF", "weight": 0.62},
            {"text": ["Misteri baru dimulai."], "color": "#FFD93D", "weight": 0.38},
        ],
    },
]


# Full 45-60s Story: "CAHAYA DI LEMBAH" (~145 words, narration + 2 short character dialogs + CTA)
FULL_STORY_SCRIPT: List[Dict[str, Any]] = [
    {
        "id": "s1_hook",
        "speaker": "narrator",
        "text": "Tepat di tengah jalan senja, sebuah cahaya biru tiba-tiba menyala dari tanah!",
        "pause_after": 0.30,
        "caption_chunks": [
            {"text": ["Di tengah jalan senja..."], "color": "#FFFFFF", "weight": 0.38},
            {"text": ["CAHAYA BIRU menyala", "tiba-tiba dari tanah!"], "color": "#FFD93D", "weight": 0.62},
        ],
    },
    {
        "id": "s2_approach",
        "speaker": "narrator",
        "text": "Raka terhenti kaget. Dengan langkah pelan dan hati-hati, ia mendekati kristal asing di hadapannya.",
        "pause_after": 0.25,
        "caption_chunks": [
            {"text": ["Raka terhenti kaget."], "color": "#FFFFFF", "weight": 0.28},
            {"text": ["Dengan langkah hati-hati,", "ia mendekati kristal itu."], "color": "#FFFFFF", "weight": 0.72},
        ],
    },
    {
        "id": "s3_pulse",
        "speaker": "narrator",
        "text": "Anehnya, setiap langkahnya dijawab denyut cahaya lembut, seolah kristal itu mengenali dirinya.",
        "pause_after": 0.28,
        "caption_chunks": [
            {"text": ["Setiap langkahnya dijawab", "denyut cahaya lembut..."], "color": "#7AF5FF", "weight": 0.56},
            {"text": ["seolah kristal itu", "mengenali dirinya."], "color": "#FFFFFF", "weight": 0.44},
        ],
    },
    {
        "id": "s4a_call",
        "speaker": "narrator",
        "text": "Tak ingin sendiri, Raka segera memanggil temannya.",
        "pause_after": 0.16,
        "caption_chunks": [
            {"text": ["Tak ingin sendiri,", "Raka memanggil temannya."], "color": "#FFFFFF", "weight": 1.0},
        ],
    },
    {
        "id": "s4b_dlg_a",
        "speaker": "A",
        "pitch": "+7Hz",
        "rate": "+12%",
        "text": "Bima! Cepat kemari, lihat cahaya ini!",
        "pause_after": 0.22,
        "caption_chunks": [
            {"text": ['"Bima! Cepat kemari,', 'lihat cahaya ini!"'], "color": "#FFD93D", "weight": 1.0, "speaker": "A"},
        ],
    },
    {
        "id": "s5_run",
        "speaker": "narrator",
        "text": "Dari ujung jalan setapak, Bima langsung berlari kencang menghampiri Raka.",
        "pause_after": 0.18,
        "caption_chunks": [
            {"text": ["Dari ujung setapak,", "Bima langsung berlari kencang!"], "color": "#FFFFFF", "weight": 1.0},
        ],
    },
    {
        "id": "s5b_dlg_b",
        "speaker": "B",
        "pitch": "-4Hz",
        "rate": "+10%",
        "text": "Wah, apa itu? Indah sekali sinarnya!",
        "pause_after": 0.30,
        "caption_chunks": [
            {"text": ['"Wah, apa itu?', 'Indah sekali sinarnya!"'], "color": "#FFD93D", "weight": 1.0, "speaker": "B"},
        ],
    },
    {
        "id": "s6_wind",
        "speaker": "narrator",
        "text": "Tiba-tiba angin kencang menerjang lembah! Pepohonan bergoyang hebat, dan cahaya kristal mulai meredup.",
        "pause_after": 0.24,
        "caption_chunks": [
            {"text": ["Tiba-tiba ANGIN KENCANG", "menerjang lembah!"], "color": "#FF9B73", "weight": 0.48},
            {"text": ["Cahaya kristal", "mulai meredup..."], "color": "#FFFFFF", "weight": 0.52},
        ],
    },
    {
        "id": "s7_shield",
        "speaker": "narrator",
        "text": "Takut sinarnya padam, Raka dan Bima merapatkan tubuh, melindungi kristal itu dari badai.",
        "pause_after": 0.34,
        "caption_chunks": [
            {"text": ["Takut sinarnya padam,", "mereka merapatkan tubuh..."], "color": "#FFFFFF", "weight": 0.52},
            {"text": ["melindungi kristal itu", "dari terpaan badai."], "color": "#FFD93D", "weight": 0.48},
        ],
    },
    {
        "id": "s8_payoff",
        "speaker": "narrator",
        "text": "Seketika, kristal membalas ketulusan mereka! Cahayanya meledak terang, melayang tinggi, lalu menghalau badai.",
        "pause_after": 0.28,
        "caption_chunks": [
            {"text": ["Kristal membalas", "ketulusan mereka!"], "color": "#FFD93D", "weight": 0.44},
            {"text": ["Cahayanya meledak terang", "dan menghalau badai!"], "color": "#7AF5FF", "weight": 0.56},
        ],
    },
    {
        "id": "s9_trail",
        "speaker": "narrator",
        "text": "Dari sinarnya, tercipta jejak cahaya berkilau yang menerangi jalan pulang mereka.",
        "pause_after": 0.30,
        "caption_chunks": [
            {"text": ["Tercipta JEJAK CAHAYA", "yang menerangi jalan pulang."], "color": "#FFD93D", "weight": 1.0},
        ],
    },
    {
        "id": "s10_ending",
        "speaker": "narrator",
        "text": "Sambil tersenyum lega, keduanya melangkah pulang bersama mengikuti jejak cahaya.",
        "pause_after": 0.28,
        "caption_chunks": [
            {"text": ["Sambil tersenyum lega,", "keduanya melangkah pulang."], "color": "#FFFFFF", "weight": 1.0},
        ],
    },
    {
        "id": "s11_cta",
        "speaker": "narrator",
        "text": "Kalau kamu menemukan kristal ini, siapa teman pertama yang bakal kamu panggil?",
        "pause_after": 0.85,
        "caption_chunks": [
            {"text": ["Kalau kamu menemukan kristal ini,"], "color": "#FFFFFF", "weight": 0.46},
            {"text": ["siapa teman pertama yang", "bakal kamu panggil? Tulis di komentar!"], "color": "#FFD93D", "weight": 0.54},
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


def synthesize_ambient_pad(
    duration: float,
    landmarks: Dict[str, float],
    story: str = "full",
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """
    Generate a soft, warm, stereo cinematic ambient pad whose harmony evolves
    across the story acts (mystery -> wonder -> friendship -> storm tension -> radiant payoff -> warm homecoming).
    """
    n = int(math.ceil(duration * sr))
    t = np.arange(n, dtype=np.float64) / sr

    if story == "full":
        t_call = landmarks.get("call_start", duration * 0.30)
        t_wind = landmarks.get("wind_start", duration * 0.50)
        t_payoff = landmarks.get("payoff_explode", duration * 0.68)
        t_end = landmarks.get("walk_home_start", duration * 0.82)
        chords = [
            # Hook & cautious approach: warm twilight Dm9
            (0.0, t_call, [146.83, 220.00, 329.63, 349.23]),
            # Calling friend & reunion: uplifting Bbmaj9 -> Fmaj7 feel
            (t_call, t_wind, [174.61, 220.00, 261.63, 329.63, 392.00]),
            # Wind escalation & shielding: tense suspended Gm9 / A7sus
            (t_wind, t_payoff, [110.00, 146.83, 196.00, 233.08, 293.66]),
            # Payoff bloom & trail of light: open radiant Dmaj9
            (t_payoff, t_end, [146.83, 220.00, 293.66, 369.99, 440.00, 587.33]),
            # Warm homecoming & CTA: gentle hopeful Gmaj7 -> Dmaj9
            (t_end, duration + 1.0, [146.83, 196.00, 293.66, 369.99, 440.00]),
        ]
    else:
        chords = [
            (0.0, duration * 0.34, [146.83, 220.00, 329.63, 349.23]),
            (duration * 0.34, duration * 0.60, [116.54, 174.61, 261.63, 293.66]),
            (duration * 0.60, duration * 0.78, [130.81, 196.00, 293.66, 329.63]),
            (duration * 0.78, duration + 1.0, [146.83, 220.00, 293.66, 369.99, 440.00]),
        ]

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    fade = 2.0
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

        lfo_l = 0.86 + 0.14 * np.sin(2.0 * np.pi * 0.16 * t + c_idx * 0.9)
        lfo_r = 0.86 + 0.14 * np.sin(2.0 * np.pi * 0.18 * t + c_idx * 1.4 + 0.7)

        chord_l = np.zeros(n, dtype=np.float64)
        chord_r = np.zeros(n, dtype=np.float64)
        for j, f in enumerate(freqs):
            detune = 0.0024 * (1 + 0.28 * j)
            phase = j * 0.83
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
            weight = 1.0 / (1.0 + 0.20 * j)
            chord_l += weight * w_l
            chord_r += weight * w_r

        norm = max(1.0, len(freqs) * 0.78)
        left += (chord_l / norm) * env * lfo_l
        right += (chord_r / norm) * env * lfo_r

    # Deep warm sub drone (D2 = 73.42 Hz)
    sub = 0.16 * np.sin(2.0 * np.pi * 73.42 * t) * (0.82 + 0.18 * np.sin(2.0 * np.pi * 0.11 * t))
    left += sub
    right += sub

    # Gentle dusk valley breeze bed
    rng = np.random.default_rng(42)
    noise = rng.standard_normal(n)
    kernel = np.ones(180, dtype=np.float64) / 180.0
    breeze = np.convolve(noise, kernel, mode="same")
    breeze = np.convolve(breeze, kernel, mode="same")
    breeze_env = 0.6 + 0.4 * np.sin(2.0 * np.pi * 0.13 * t + 0.5)
    left += breeze * breeze_env * 0.14
    right += np.roll(breeze, 900) * breeze_env * 0.14

    master_env = np.ones(n, dtype=np.float64)
    fi_n = min(n, int(0.8 * sr))
    fo_n = min(n, int(1.6 * sr))
    master_env[:fi_n] *= np.linspace(0.0, 1.0, fi_n) ** 1.3
    master_env[-fo_n:] *= np.linspace(1.0, 0.0, fo_n) ** 1.5

    stereo = np.stack([left * master_env, right * master_env], axis=1)
    peak = np.max(np.abs(stereo)) + 1e-9
    return (stereo / peak * 0.28).astype(np.float32)


def synthesize_full_story_sfx(
    duration: float,
    landmarks: Dict[str, float],
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """
    Synthesize all story SFX synced to locked VO landmarks:
    1. Hook crystal ignition burst (sudden glow chime + sub thump)
    2. Rhythmic crystal heartbeat pulses responding to Stickman A's footsteps
    3. Escalation howling valley wind storm (bandpassed stereo gusts + low rumble)
    4. Payoff crystal light explosion (sub-bloom + airy sweep + radiant sparkle arpeggio)
    5. Sequential trail-of-light bell chimes guiding them home
    """
    n = int(math.ceil(duration * sr))
    sfx_l = np.zeros(n, dtype=np.float64)
    sfx_r = np.zeros(n, dtype=np.float64)

    def add_tone(
        start_s: float,
        dur_s: float,
        freq: float,
        amp: float,
        pan: float = 0.0,
        attack: float = 0.015,
        decay_ratio: float = 0.34,
    ):
        i0 = int(start_s * sr)
        length = int(dur_s * sr)
        if i0 >= n or length <= 0 or i0 < 0:
            return
        i1 = min(n, i0 + length)
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        att_n = max(1, int(attack * sr))
        env = np.exp(-tt / max(0.08, dur_s * decay_ratio))
        if att_n < m:
            env[:att_n] *= np.linspace(0.0, 1.0, att_n)
        sig = (
            0.72 * np.sin(2.0 * np.pi * freq * tt)
            + 0.22 * np.sin(2.0 * np.pi * (freq * 2.004) * tt) * np.exp(-tt * 3.8)
            + 0.06 * np.sin(2.0 * np.pi * (freq * 3.01) * tt) * np.exp(-tt * 6.5)
        ) * env * amp
        gl = math.sqrt(0.5 * (1.0 - pan))
        gr = math.sqrt(0.5 * (1.0 + pan))
        sfx_l[i0:i1] += sig * gl
        sfx_r[i0:i1] += sig * gr

    def add_sub_bloom(center_s: float, dur_s: float, f_hi: float, f_lo: float, amp: float):
        i0 = max(0, int(center_s * sr))
        i1 = min(n, i0 + int(dur_s * sr))
        if i1 <= i0:
            return
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        f_inst = f_lo + (f_hi - f_lo) * np.exp(-tt * 2.6)
        phase = 2.0 * np.pi * np.cumsum(f_inst) / sr
        env = np.minimum(1.0, tt / 0.09) * np.exp(-tt * (2.2 / max(0.6, dur_s)))
        sig = amp * np.sin(phase) * env
        sfx_l[i0:i1] += sig
        sfx_r[i0:i1] += sig

    # 1. HOOK CRYSTAL IGNITION (sudden magical spark in first 3 seconds!)
    t_hook = landmarks.get("hook_ignite", 1.65)
    add_sub_bloom(t_hook, 1.4, 125.0, 58.0, 0.28)
    add_tone(t_hook, 1.6, 587.33, 0.20, pan=-0.20, attack=0.008)
    add_tone(t_hook + 0.05, 1.7, 880.00, 0.18, pan=0.22, attack=0.008)
    add_tone(t_hook + 0.12, 1.9, 1318.51, 0.15, pan=-0.10, attack=0.01)
    add_tone(t_hook + 0.22, 2.0, 1760.00, 0.11, pan=0.15, attack=0.012)

    # 2. STEP-REACTIVE CRYSTAL PULSES (during approach & pulse beat)
    t_pulse_start = landmarks.get("pulse_start", 9.0)
    t_pulse_end = landmarks.get("pulse_end", 14.0)
    pulse_span = max(2.0, t_pulse_end - t_pulse_start)
    for k, (frac, f1, f2, pan) in enumerate(
        [
            (0.08, 440.0, 659.25, -0.18),
            (0.42, 523.25, 783.99, 0.16),
            (0.76, 587.33, 880.00, -0.12),
        ]
    ):
        tp = t_pulse_start + pulse_span * frac
        add_tone(tp, 1.35, f1, 0.14, pan=pan, attack=0.02, decay_ratio=0.40)
        add_tone(tp + 0.09, 1.45, f2, 0.11, pan=-pan, attack=0.02, decay_ratio=0.40)

    # Subtle touch shimmer when both friends look closely before wind hits
    t_dlg_b = landmarks.get("dlg_b_start", 21.0)
    add_tone(t_dlg_b + 0.2, 1.4, 987.77, 0.09, pan=0.20, attack=0.015)
    add_tone(t_dlg_b + 0.34, 1.5, 1479.98, 0.08, pan=-0.20, attack=0.015)

    # 3. ESCALATION: HOWLING VALLEY WIND STORM
    t_wind_start = landmarks.get("wind_start", 25.0)
    t_payoff = landmarks.get("payoff_explode", 36.5)
    wind_dur = max(2.0, (t_payoff + 0.35) - (t_wind_start - 0.4))
    i0 = max(0, int((t_wind_start - 0.4) * sr))
    i1 = min(n, i0 + int(wind_dur * sr))
    if i1 > i0:
        m = i1 - i0
        tt = np.arange(m, dtype=np.float64) / sr
        rng = np.random.default_rng(2026)
        wn = rng.standard_normal(m)

        # Bandpass wind rush (difference of moving averages) + deeper rumble
        k_fast = np.ones(22, dtype=np.float64) / 22.0
        k_mid = np.ones(110, dtype=np.float64) / 110.0
        k_deep = np.ones(340, dtype=np.float64) / 340.0
        rush = np.convolve(wn, k_fast, mode="same") - np.convolve(wn, k_mid, mode="same")
        rumble = np.convolve(wn, k_deep, mode="same")

        # Smooth wind swell envelope: ramps up rapidly, gusts strongly, cuts cleanly on payoff blast
        u = tt / max(0.5, wind_dur)
        ramp_in = np.clip(tt / 1.1, 0.0, 1.0) ** 1.3
        ramp_out = np.clip((wind_dur - tt) / 0.55, 0.0, 1.0) ** 1.5
        gusts = 0.68 + 0.32 * np.sin(2.0 * np.pi * 0.48 * tt) + 0.18 * np.sin(2.0 * np.pi * 1.15 * tt + 0.9)
        w_env = ramp_in * ramp_out * gusts

        # Whistling wind harmonic modulation (subtle eerie howl ~280-420 Hz)
        howl_freq = 290.0 + 95.0 * np.sin(2.0 * np.pi * 0.27 * tt) + 40.0 * np.sin(2.0 * np.pi * 0.63 * tt)
        howl_phase = 2.0 * np.pi * np.cumsum(howl_freq) / sr
        howl = 0.075 * np.sin(howl_phase) * (0.5 + 0.5 * np.sin(2.0 * np.pi * 0.38 * tt + 1.1))

        # Stereo sweep across valley
        pan_l = 0.72 + 0.28 * np.sin(2.0 * np.pi * 0.33 * tt)
        pan_r = 0.72 - 0.28 * np.sin(2.0 * np.pi * 0.33 * tt)

        wind_l = (rush * 0.42 + rumble * 0.58 + howl) * w_env * pan_l
        wind_r = (np.roll(rush, 380) * 0.42 + np.roll(rumble, 620) * 0.58 + howl * 0.9) * w_env * pan_r
        sfx_l[i0:i1] += wind_l * 0.62
        sfx_r[i0:i1] += wind_r * 0.62

    # 4. PAYOFF: RADIANT CRYSTAL EXPLOSION & LEVITATION BLOOM
    add_sub_bloom(t_payoff - 0.08, 2.8, 130.0, 52.0, 0.38)
    # Airy shimmer whoosh burst
    b0 = max(0, int((t_payoff - 0.12) * sr))
    b1 = min(n, b0 + int(2.6 * sr))
    if b1 > b0:
        m = b1 - b0
        tt = np.arange(m, dtype=np.float64) / sr
        rng = np.random.default_rng(777)
        wn = rng.standard_normal(m)
        k_fast = np.ones(16, dtype=np.float64) / 16.0
        k_slow = np.ones(84, dtype=np.float64) / 84.0
        shimmer = np.convolve(wn, k_fast, mode="same") - np.convolve(wn, k_slow, mode="same")
        w_env = np.minimum(1.0, tt / 0.16) * np.exp(-tt * 1.55)
        sfx_l[b0:b1] += shimmer * w_env * 0.26
        sfx_r[b0:b1] += np.roll(shimmer, 240) * w_env * 0.26

    sparkle_notes = [
        (0.00, 587.33, 0.24, -0.35),
        (0.08, 880.00, 0.22, 0.30),
        (0.17, 1174.66, 0.20, -0.25),
        (0.28, 1479.98, 0.18, 0.35),
        (0.42, 1760.00, 0.16, -0.20),
        (0.60, 2349.32, 0.12, 0.25),
        (0.88, 1479.98, 0.10, -0.30),
        (1.22, 1760.00, 0.09, 0.20),
        (1.60, 2349.32, 0.08, -0.15),
    ]
    for dt, freq, amp, pan in sparkle_notes:
        add_tone(t_payoff + dt, 2.3, freq, amp, pan=pan, attack=0.008)

    # 5. TRAIL OF LIGHT CASCADE (sequential luminous stepping chimes)
    t_trail = landmarks.get("trail_start", t_payoff + 4.2)
    trail_notes = [587.33, 659.25, 739.99, 880.00, 1174.66, 1318.51, 1479.98, 1760.00]
    for idx, freq in enumerate(trail_notes):
        pan = -0.35 + (idx / max(1, len(trail_notes) - 1)) * 0.70
        add_tone(t_trail + idx * 0.22, 1.8, freq, 0.11, pan=pan, attack=0.012, decay_ratio=0.38)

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
    intro_hold: float = 0.45,
    story: str = "full",
    script: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    if script is not None:
        lines = script
    else:
        lines = FULL_STORY_SCRIPT if story == "full" else SHORT_STORY_SCRIPT

    segments_info: List[Dict[str, Any]] = []
    vo_chunks: List[Tuple[float, np.ndarray]] = []
    captions: List[Dict[str, Any]] = []
    speaking_windows: List[Dict[str, Any]] = []

    cursor = intro_hold
    for idx, item in enumerate(lines):
        mp3_path = out_dir / f"vo_{idx + 1:02d}_{item['id']}.mp3"
        seg_voice = item.get("voice", voice)
        seg_rate = item.get("rate", rate)
        seg_pitch = item.get("pitch", "+0Hz")
        boundaries = await synthesize_line_edge_tts(
            item["text"],
            voice=seg_voice,
            rate=seg_rate,
            out_mp3=mp3_path,
            pitch=seg_pitch,
        )
        raw_audio = decode_audio_to_float32_mono(mp3_path, SAMPLE_RATE)
        trimmed = trim_silence(raw_audio, threshold=0.004, pad_samples=int(0.035 * SAMPLE_RATE))

        # Normalize per-line loudness smoothly so narration and dialogs feel balanced
        rms = float(np.sqrt(np.mean(trimmed**2)) + 1e-9)
        target_rms = 0.21
        trimmed = trimmed * min(2.6, target_rms / rms)
        trimmed = np.tanh(trimmed * 1.15) / 1.15

        seg_dur = float(trimmed.size / SAMPLE_RATE)
        seg_start = cursor
        seg_end = seg_start + seg_dur

        vo_chunks.append((seg_start, trimmed))
        speaker = item.get("speaker", "narrator")
        segments_info.append(
            {
                "id": item["id"],
                "speaker": speaker,
                "text": item["text"],
                "start": round(seg_start, 3),
                "end": round(seg_end, 3),
                "duration": round(seg_dur, 3),
                "mp3": str(mp3_path),
                "boundaries": boundaries,
            }
        )

        if speaker in ("A", "B"):
            speaking_windows.append(
                {
                    "speaker": speaker,
                    "start": round(seg_start, 3),
                    "end": round(seg_end, 3),
                    "segment_id": item["id"],
                }
            )

        # Build caption beats synced tightly to this VO segment's start & end
        chunks = item.get("caption_chunks") or [{"text": [item["text"]], "color": "#FFFFFF", "weight": 1.0}]
        total_w = sum(c.get("weight", 1.0) for c in chunks)
        c_cur = seg_start
        for ci, ch in enumerate(chunks):
            ch_dur = seg_dur * (ch.get("weight", 1.0) / total_w)
            ch_end = seg_end if ci == len(chunks) - 1 else c_cur + ch_dur
            ch_speaker = ch.get("speaker", speaker)
            if ch_speaker in ("A", "B") and speaker == "narrator":
                speaking_windows.append(
                    {
                        "speaker": ch_speaker,
                        "start": round(c_cur, 3),
                        "end": round(ch_end, 3),
                        "segment_id": item["id"],
                    }
                )
            captions.append(
                {
                    "segment_id": item["id"],
                    "speaker": ch_speaker,
                    "start": round(c_cur, 3),
                    "end": round(ch_end + (0.14 if ci == len(chunks) - 1 else -0.02), 3),
                    "lines": ch["text"],
                    "color": ch.get("color", "#FFFFFF"),
                }
            )
            c_cur = ch_end

        cursor = seg_end + float(item.get("pause_after", 0.40))

    total_duration = round(cursor, 3)

    by_id = {s["id"]: s for s in segments_info}

    if story == "full":
        s1 = by_id["s1_hook"]
        s2 = by_id["s2_approach"]
        s3 = by_id["s3_pulse"]
        s4a = by_id["s4a_call"]
        s4b = by_id["s4b_dlg_a"]
        s5 = by_id["s5_run"]
        s5b = by_id["s5b_dlg_b"]
        s6 = by_id["s6_wind"]
        s7 = by_id["s7_shield"]
        s8 = by_id["s8_payoff"]
        s9 = by_id["s9_trail"]
        s10 = by_id["s10_ending"]
        s11 = by_id["s11_cta"]

        landmarks = {
            "hook_start": s1["start"],
            "hook_ignite": round(s1["start"] + s1["duration"] * 0.44, 3),
            "hook_end": s1["end"],
            "approach_start": s2["start"],
            "approach_end": s2["end"],
            "pulse_start": s3["start"],
            "pulse_end": s3["end"],
            "call_start": s4a["start"],
            "dlg_a_start": s4b["start"],
            "dlg_a_end": s4b["end"],
            "run_start": s5["start"],
            "run_end": s5["end"],
            "dlg_b_start": s5b["start"],
            "dlg_b_end": s5b["end"],
            "wind_start": s6["start"],
            "wind_peak": round(s6["start"] + s6["duration"] * 0.55, 3),
            "shield_start": s7["start"],
            "shield_end": s7["end"],
            "payoff_start": s8["start"],
            "payoff_explode": round(s8["start"] + s8["duration"] * 0.34, 3),
            "levitate_start": round(s8["start"] + s8["duration"] * 0.45, 3),
            "trail_start": s9["start"],
            "trail_end": s9["end"],
            "walk_home_start": s10["start"],
            "walk_home_end": s10["end"],
            "cta_start": s11["start"],
            "cta_end": s11["end"],
        }
    else:
        s1 = segments_info[0]
        s2 = segments_info[1] if len(segments_info) > 1 else s1
        s3 = segments_info[2] if len(segments_info) > 2 else s2
        s4 = segments_info[3] if len(segments_info) > 3 else s3
        touch_time = round(s3["start"] + 0.35, 3)
        explode_time = round(s3["start"] + s3["duration"] * 0.42, 3)
        levitate_time = round(s4["start"], 3)
        landmarks = {
            "discovery_start": s1["start"],
            "discovery_end": s1["end"],
            "friend_start": s2["start"],
            "friend_end": s2["end"],
            "touch_start": s3["start"],
            "touch_time": touch_time,
            "explode_time": explode_time,
            "levitate_time": levitate_time,
            "payoff_end": s4["end"],
        }

    # Mix final stereo track: VO (dominant center) + Ambient Pad (auto-ducked) + Key-Moment SFX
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
    sfx_duck = 1.0 - 0.25 * np.clip(smooth_act, 0.0, 1.0)

    pad_stereo = synthesize_ambient_pad(total_duration, landmarks, story=story, sr=SAMPLE_RATE)[:n_total]
    sfx_stereo = synthesize_full_story_sfx(total_duration, landmarks, sr=SAMPLE_RATE)[:n_total]

    mix = np.zeros((n_total, 2), dtype=np.float32)
    mix[:, 0] = vo_track * 0.94 + pad_stereo[:, 0] * music_gain * 0.56 + sfx_stereo[:, 0] * sfx_duck * 0.72
    mix[:, 1] = vo_track * 0.94 + pad_stereo[:, 1] * music_gain * 0.56 + sfx_stereo[:, 1] * sfx_duck * 0.72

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
        "story": story,
        "title": "CAHAYA DI LEMBAH",
        "subtitle": "Cerita Penuh · 3D Three.js",
        "badge": "CAHAYA DI LEMBAH · 2D-IN-3D",
        "voice": voice,
        "rate": rate,
        "fps": 30,
        "duration": total_duration,
        "word_count": word_count,
        "intro_end": 2.4 if story == "full" else intro_hold,
        "landmarks": landmarks,
        "speaking_windows": speaking_windows,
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
    parser.add_argument("--out-dir", type=Path, default=Path("renders/.tmp/audio_full"), help="Output directory")
    parser.add_argument("--story", type=str, choices=["full", "short"], default="full", help="Story script preset")
    parser.add_argument("--voice", type=str, default="id-ID-ArdiNeural", help="edge-tts Indonesian voice")
    parser.add_argument("--rate", type=str, default="+4%", help="edge-tts speaking rate (e.g. +0%, +4%, +8%)")
    parser.add_argument("--intro-hold", type=float, default=0.45, help="Initial lead-in before first VO line (seconds)")
    args = parser.parse_args()

    timing = asyncio.run(
        build_audio_and_timing(
            out_dir=args.out_dir,
            voice=args.voice,
            rate=args.rate,
            intro_hold=args.intro_hold,
            story=args.story,
        )
    )
    print(f"Story        : {timing['story']} ({timing['word_count']} words)")
    print(f"VO Voice     : {timing['voice']} (rate {timing['rate']})")
    print(f"Total Dur    : {timing['duration']:.3f}s")
    print(f"Landmarks    : {json.dumps(timing['landmarks'], indent=2)}")
    for seg in timing["segments"]:
        print(f"  [{seg['start']:5.2f}s - {seg['end']:5.2f}s] ({seg['duration']:.2f}s) [{seg['speaker']}] {seg['text']}")
    print(f"Audio WAV    : {timing['audio_wav']}")
    print(f"Audio M4A    : {timing['audio_m4a']}")
    print(f"Timing JSON  : {args.out_dir / 'timing.json'}")


if __name__ == "__main__":
    main()
