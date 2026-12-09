#!/usr/bin/env python3
"""
Stickman 2D-in-3D Pseudo-3D Diorama Animation Engine (Segment Zero style).

Reusable renderer & H.264 encoder for vertical 1080x1920 @ 30fps story Shorts
using pure Python (Pillow) + imageio-ffmpeg. Supports both `--mode grey`
(grey draft blockout) and `--mode final` (full lit diorama + captions).
"""

from __future__ import annotations

import argparse
import math
import os
import subprocess
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# Math & Interpolation Utilities
# ---------------------------------------------------------------------------


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def smoothstep(t: float) -> float:
    t = clamp(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def ease_in_out_cubic(t: float) -> float:
    t = clamp(t, 0.0, 1.0)
    if t < 0.5:
        return 4.0 * t * t * t
    return 1.0 - ((-2.0 * t + 2.0) ** 3) / 2.0


def lerp_color(
    c1: Tuple[int, int, int], c2: Tuple[int, int, int], t: float
) -> Tuple[int, int, int]:
    t = clamp(t, 0.0, 1.0)
    return (
        int(round(c1[0] + (c2[0] - c1[0]) * t)),
        int(round(c1[1] + (c2[1] - c1[1]) * t)),
        int(round(c1[2] + (c2[2] - c1[2]) * t)),
    )


# ---------------------------------------------------------------------------
# Lighting Mood Presets (Segment Zero inspired warm-vs-cool palettes)
# ---------------------------------------------------------------------------

MOODS: Dict[str, Dict[str, Any]] = {
    "dusk": {
        "sky_stops": [
            (0.00, (18, 22, 52)),
            (0.32, (46, 36, 82)),
            (0.62, (124, 62, 94)),
            (0.84, (222, 114, 82)),
            (1.00, (248, 178, 108)),
        ],
        "sun_color": (255, 214, 138),
        "sun_glow": (255, 146, 84),
        "cloud_color": (226, 138, 118, 88),
        "haze_color": (214, 134, 108),
        "hills": [
            (78, 60, 102),
            (54, 48, 84),
            (38, 42, 68),
        ],
        "hill_rim": (235, 148, 102),
        "ground_far": (52, 52, 74),
        "ground_near": (68, 82, 72),
        "ground_band": (56, 68, 64),
        "path_far": (110, 90, 92),
        "path_near": (156, 126, 98),
        "path_edge": (122, 98, 78),
        "shadow_rgba": (24, 22, 48, 120),
        "tree_trunk": (78, 52, 44),
        "tree_leaves": (42, 78, 72),
        "tree_leaves_hi": (72, 116, 92),
        "rock_base": (84, 84, 104),
        "rock_hi": (132, 124, 136),
        "rock_dark": (48, 48, 68),
        "stars_alpha": 165,
        "sun_pos": (0.64, 0.44),
    },
    "golden_hour": {
        "sky_stops": [
            (0.00, (46, 78, 132)),
            (0.40, (118, 122, 152)),
            (0.75, (236, 154, 88)),
            (1.00, (255, 214, 132)),
        ],
        "sun_color": (255, 240, 176),
        "sun_glow": (255, 182, 86),
        "cloud_color": (255, 210, 154, 110),
        "haze_color": (245, 186, 118),
        "hills": [
            (126, 102, 118),
            (94, 84, 98),
            (66, 74, 74),
        ],
        "hill_rim": (255, 198, 116),
        "ground_far": (94, 96, 82),
        "ground_near": (114, 122, 76),
        "ground_band": (96, 106, 68),
        "path_far": (166, 136, 102),
        "path_near": (196, 158, 110),
        "path_edge": (148, 118, 82),
        "shadow_rgba": (44, 34, 62, 108),
        "tree_trunk": (94, 62, 46),
        "tree_leaves": (66, 108, 66),
        "tree_leaves_hi": (122, 156, 78),
        "rock_base": (118, 108, 106),
        "rock_hi": (176, 154, 132),
        "rock_dark": (72, 64, 74),
        "stars_alpha": 0,
        "sun_pos": (0.70, 0.40),
    },
    "daylight": {
        "sky_stops": [
            (0.00, (68, 138, 218)),
            (0.55, (132, 192, 240)),
            (1.00, (206, 232, 246)),
        ],
        "sun_color": (255, 250, 214),
        "sun_glow": (255, 236, 172),
        "cloud_color": (255, 255, 255, 165),
        "haze_color": (196, 224, 240),
        "hills": [
            (124, 156, 182),
            (92, 132, 144),
            (68, 112, 98),
        ],
        "hill_rim": (182, 214, 212),
        "ground_far": (106, 142, 98),
        "ground_near": (118, 158, 92),
        "ground_band": (102, 142, 82),
        "path_far": (184, 164, 128),
        "path_near": (204, 178, 136),
        "path_edge": (162, 138, 102),
        "shadow_rgba": (46, 62, 92, 96),
        "tree_trunk": (108, 72, 50),
        "tree_leaves": (58, 126, 74),
        "tree_leaves_hi": (102, 168, 96),
        "rock_base": (132, 138, 146),
        "rock_hi": (182, 188, 194),
        "rock_dark": (84, 92, 106),
        "stars_alpha": 0,
        "sun_pos": (0.74, 0.28),
    },
    "foggy_night": {
        "sky_stops": [
            (0.00, (10, 16, 32)),
            (0.55, (20, 36, 56)),
            (1.00, (44, 72, 88)),
        ],
        "sun_color": (222, 238, 250),
        "sun_glow": (110, 168, 198),
        "cloud_color": (92, 128, 146, 70),
        "haze_color": (56, 88, 102),
        "hills": [
            (36, 58, 74),
            (26, 44, 58),
            (20, 34, 48),
        ],
        "hill_rim": (96, 144, 164),
        "ground_far": (30, 48, 58),
        "ground_near": (36, 56, 60),
        "ground_band": (28, 46, 52),
        "path_far": (62, 78, 86),
        "path_near": (84, 96, 98),
        "path_edge": (56, 68, 74),
        "shadow_rgba": (10, 16, 28, 135),
        "tree_trunk": (44, 38, 44),
        "tree_leaves": (26, 56, 58),
        "tree_leaves_hi": (48, 88, 92),
        "rock_base": (56, 70, 82),
        "rock_hi": (92, 112, 124),
        "rock_dark": (30, 40, 52),
        "stars_alpha": 220,
        "sun_pos": (0.30, 0.25),
    },
    "storm": {
        "sky_stops": [
            (0.00, (34, 42, 56)),
            (0.55, (68, 78, 92)),
            (1.00, (118, 126, 132)),
        ],
        "sun_color": (196, 204, 210),
        "sun_glow": (146, 158, 168),
        "cloud_color": (84, 94, 108, 135),
        "haze_color": (112, 120, 128),
        "hills": [
            (72, 80, 92),
            (56, 66, 76),
            (44, 54, 62),
        ],
        "hill_rim": (132, 140, 146),
        "ground_far": (64, 74, 72),
        "ground_near": (72, 84, 74),
        "ground_band": (58, 70, 64),
        "path_far": (114, 112, 104),
        "path_near": (134, 126, 112),
        "path_edge": (98, 94, 84),
        "shadow_rgba": (24, 30, 44, 118),
        "tree_trunk": (68, 54, 48),
        "tree_leaves": (48, 74, 64),
        "tree_leaves_hi": (76, 102, 88),
        "rock_base": (88, 94, 102),
        "rock_hi": (124, 130, 138),
        "rock_dark": (54, 58, 68),
        "stars_alpha": 0,
        "sun_pos": (0.62, 0.34),
    },
}


# ---------------------------------------------------------------------------
# Camera & Scene Data Structures
# ---------------------------------------------------------------------------


@dataclass
class Camera3D:
    x: float = 0.0
    y: float = 2.0
    z: float = -8.0
    yaw: float = 0.0      # radians, positive turns camera right
    pitch: float = -0.10  # radians, negative tilts camera slightly downward
    focal: float = 1180.0

    def project(
        self, X: float, Y: float, Z: float, width: int, height: int
    ) -> Optional[Tuple[float, float, float, float]]:
        dx = X - self.x
        dy = Y - self.y
        dz = Z - self.z

        cy = math.cos(-self.yaw)
        sy = math.sin(-self.yaw)
        rx = dx * cy + dz * sy
        rz = -dx * sy + dz * cy

        cp = math.cos(-self.pitch)
        sp = math.sin(-self.pitch)
        ry = dy * cp - rz * sp
        rz2 = dy * sp + rz * cp

        if rz2 <= 0.35:
            return None

        scale = self.focal / rz2
        u = width * 0.5 + rx * scale
        v = height * 0.50 - ry * scale
        return (u, v, scale, rz2)

    def horizon_y(self, height: int) -> float:
        return height * 0.50 + math.tan(self.pitch) * self.focal


def eval_camera_track(keyframes: Sequence[Tuple[float, Camera3D]], t: float) -> Camera3D:
    if t <= keyframes[0][0]:
        return keyframes[0][1]
    if t >= keyframes[-1][0]:
        return keyframes[-1][1]
    for i in range(len(keyframes) - 1):
        t0, c0 = keyframes[i]
        t1, c1 = keyframes[i + 1]
        if t0 <= t <= t1:
            alpha = ease_in_out_cubic((t - t0) / max(1e-6, t1 - t0))
            return Camera3D(
                x=lerp(c0.x, c1.x, alpha),
                y=lerp(c0.y, c1.y, alpha),
                z=lerp(c0.z, c1.z, alpha),
                yaw=lerp(c0.yaw, c1.yaw, alpha),
                pitch=lerp(c0.pitch, c1.pitch, alpha),
                focal=lerp(c0.focal, c1.focal, alpha),
            )
    return keyframes[-1][1]


@dataclass
class StickmanSpec:
    x: float
    y: float
    z: float
    facing: float = 1.0          # +1 right, -1 left
    pose: str = "idle"           # idle, walk, run, point, wave, inspect, reach, surprised, amazed
    phase: float = 0.0
    expression: str = "neutral"  # neutral, curious, surprised, speaking, amazed, happy
    look_x: float = 0.0          # eye pupil horizontal offset [-1..1]
    look_y: float = 0.0          # eye pupil vertical offset [-1..1]
    tunic_color: Tuple[int, int, int] = (224, 90, 71)
    accent_color: Tuple[int, int, int] = (244, 201, 93)
    hat: str = "beanie"          # beanie, explorer, cap, none
    glasses: bool = False
    scarf: bool = False
    alert_symbol: str = ""       # "!", "?", ""
    glow_tint: Tuple[int, int, int] = (80, 245, 255)
    glow_strength: float = 0.0   # 0..1 bounce light from glowing objects


@dataclass
class PropSpec:
    kind: str                    # tree, rock, signpost, grass, artifact
    x: float
    y: float
    z: float
    size: float = 1.0
    extra: Dict[str, Any] = field(default_factory=dict)


@dataclass
class CaptionBeat:
    start: float
    end: float
    lines: List[str]
    color: Tuple[int, int, int] = (255, 255, 255)  # White or Gold-Yellow


@dataclass
class TitleCardSpec:
    badge: str
    title: str
    subtitle: str
    duration: float = 2.0


@dataclass
class SceneState:
    camera: Camera3D
    mood: str = "dusk"
    props: List[PropSpec] = field(default_factory=list)
    characters: List[StickmanSpec] = field(default_factory=list)
    title_card: Optional[TitleCardSpec] = None
    caption: Optional[Tuple[CaptionBeat, float]] = None  # (beat, elapsed_in_beat)
    time_sec: float = 0.0
    ambient_glow_boost: float = 0.0  # 0..1 overall magical glow brightening


# ---------------------------------------------------------------------------
# Font & Sprite Helpers
# ---------------------------------------------------------------------------


def find_bold_font() -> str:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    raise FileNotFoundError("No bold TrueType font found on system.")


def find_regular_font() -> str:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return find_bold_font()


def make_radial_glow_sprite(
    rgb: Tuple[int, int, int], size: int = 256, power: float = 2.2
) -> Image.Image:
    """Create a smooth precomputed radial glow RGBA sprite."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = img.load()
    half = (size - 1) * 0.5
    r, g, b = rgb
    for y in range(size):
        dy = (y - half) / half
        dy2 = dy * dy
        for x in range(size):
            dx = (x - half) / half
            d = math.sqrt(dx * dx + dy2)
            if d < 1.0:
                a = int(255 * ((1.0 - d) ** power))
                px[x, y] = (r, g, b, a)
    return img


def make_vignette(width: int, height: int, strength: int = 115) -> Image.Image:
    """Precompute a subtle cinematic dark-cool vignette."""
    small_w, small_h = 135, 240
    img = Image.new("RGBA", (small_w, small_h), (0, 0, 0, 0))
    px = img.load()
    for y in range(small_h):
        ny = (y / (small_h - 1)) * 2.0 - 1.0
        for x in range(small_w):
            nx = (x / (small_w - 1)) * 2.0 - 1.0
            d = math.sqrt(nx * nx * 0.85 + ny * ny * 0.95)
            v = clamp((d - 0.58) / 0.72, 0.0, 1.0)
            a = int(strength * (v * v))
            px[x, y] = (12, 14, 28, a)
    return img.resize((width, height), Image.Resampling.BILINEAR)


# ---------------------------------------------------------------------------
# Pseudo-3D Diorama Renderer
# ---------------------------------------------------------------------------


class DioramaRenderer:
    def __init__(self, width: int = 1080, height: int = 1920, mode: str = "final"):
        self.width = width
        self.height = height
        self.mode = mode  # "final" or "grey"
        self.bold_font_path = find_bold_font()
        self.reg_font_path = find_regular_font()
        self._font_cache: Dict[Tuple[str, int], ImageFont.FreeTypeFont] = {}
        self._glow_cache: Dict[Tuple[int, int, int, int], Image.Image] = {}
        self._sky_cache: Dict[Tuple[str, int], Image.Image] = {}
        self._vignette = make_vignette(width, height, strength=105)
        self._stars = self._generate_stars(68)
        self._clouds = [
            (-0.15, 0.14, 240, 42, 0.018),
            (0.45, 0.21, 310, 52, 0.012),
            (0.92, 0.11, 220, 38, 0.022),
            (0.18, 0.29, 270, 44, 0.015),
            (0.76, 0.27, 250, 40, 0.014),
        ]
        self._dust_particles = self._generate_dust(42)

    def _font(self, path: str, size: int) -> ImageFont.FreeTypeFont:
        key = (path, size)
        if key not in self._font_cache:
            self._font_cache[key] = ImageFont.truetype(path, size)
        return self._font_cache[key]

    def _glow(self, rgb: Tuple[int, int, int], power_x10: int = 22) -> Image.Image:
        key = (rgb[0], rgb[1], rgb[2], power_x10)
        if key not in self._glow_cache:
            self._glow_cache[key] = make_radial_glow_sprite(
                rgb, size=220, power=power_x10 / 10.0
            )
        return self._glow_cache[key]

    @staticmethod
    def _generate_stars(count: int) -> List[Tuple[float, float, float, float]]:
        stars = []
        seed = 1337
        for i in range(count):
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            x = (seed % 10000) / 10000.0
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            y = 0.02 + ((seed % 10000) / 10000.0) * 0.36
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            r = 1.4 + ((seed % 100) / 100.0) * 2.3
            phase = i * 0.91
            stars.append((x, y, r, phase))
        return stars

    @staticmethod
    def _generate_dust(count: int) -> List[Tuple[float, float, float, float]]:
        pts = []
        seed = 4242
        for i in range(count):
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            ang = ((seed % 10000) / 10000.0) * math.tau
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            rad = 0.15 + ((seed % 10000) / 10000.0) * 1.45
            seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
            spd = 0.35 + ((seed % 1000) / 1000.0) * 0.85
            pts.append((ang, rad, spd, i * 0.43))
        return pts

    def _paste_glow(
        self,
        canvas: Image.Image,
        cx: float,
        cy: float,
        rx: float,
        ry: float,
        rgb: Tuple[int, int, int],
        alpha_scale: float = 1.0,
        power_x10: int = 22,
    ) -> None:
        if alpha_scale <= 0.01 or rx < 2 or ry < 2:
            return
        sprite = self._glow(rgb, power_x10)
        w = max(4, int(round(rx * 2)))
        h = max(4, int(round(ry * 2)))
        scaled = sprite.resize((w, h), Image.Resampling.BILINEAR)
        if alpha_scale < 0.995:
            r_ch, g_ch, b_ch, a_ch = scaled.split()
            a_ch = a_ch.point(lambda a: int(a * clamp(alpha_scale, 0.0, 1.0)))
            scaled = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch))
        x0 = int(round(cx - w * 0.5))
        y0 = int(round(cy - h * 0.5))
        canvas.alpha_composite(scaled, (x0, y0))

    # ------------------------------------------------------------------
    # Background: Sky, Sun/Moon, Clouds, Parallax Hills
    # ------------------------------------------------------------------

    def _make_sky_gradient(self, mood_name: str, sky_h: int) -> Image.Image:
        sky_h = max(200, min(self.height, sky_h))
        key = (mood_name, sky_h)
        if key in self._sky_cache:
            return self._sky_cache[key]

        stops = MOODS[mood_name]["sky_stops"]
        strip = Image.new("RGBA", (1, sky_h))
        px = strip.load()
        for y in range(sky_h):
            f = y / max(1, sky_h - 1)
            col = stops[-1][1]
            for i in range(len(stops) - 1):
                s0, c0 = stops[i]
                s1, c1 = stops[i + 1]
                if s0 <= f <= s1:
                    col = lerp_color(c0, c1, (f - s0) / max(1e-6, s1 - s0))
                    break
            px[0, y] = (*col, 255)
        grad = strip.resize((self.width, sky_h), Image.Resampling.BILINEAR)
        if len(self._sky_cache) > 12:
            self._sky_cache.clear()
        self._sky_cache[key] = grad
        return grad

    def _draw_sky_and_hills(
        self, canvas: Image.Image, state: SceneState, horizon_y: float
    ) -> None:
        cam = state.camera
        t = state.time_sec
        W, H = self.width, self.height

        if self.mode == "grey":
            draw = ImageDraw.Draw(canvas, "RGBA")
            draw.rectangle([0, 0, W, int(horizon_y) + 8], fill=(182, 194, 206, 255))
            # Simple flat grey parallax hills
            for idx, (pf, base_off, amp, col) in enumerate(
                [
                    (0.14, -145, 78, (148, 156, 166, 255)),
                    (0.30, -82, 56, (124, 132, 142, 255)),
                    (0.52, -26, 36, (102, 110, 120, 255)),
                ]
            ):
                shift = (cam.x * 75.0 + cam.yaw * 780.0) * pf
                pts = [(0, int(horizon_y + 120))]
                for sx in range(0, W + 40, 36):
                    wx = (sx + shift) * 0.0042 + idx * 1.7
                    hy = (
                        horizon_y
                        + base_off
                        - math.sin(wx) * amp
                        - math.cos(wx * 2.1 + idx) * (amp * 0.38)
                    )
                    pts.append((sx, int(hy)))
                pts.append((W, int(horizon_y + 120)))
                draw.polygon(pts, fill=col)
            return

        mood = MOODS[state.mood]
        sky_h = int(clamp(horizon_y + 90, 300, H))
        sky_grad = self._make_sky_gradient(state.mood, sky_h)
        canvas.paste(sky_grad, (0, 0))
        draw = ImageDraw.Draw(canvas, "RGBA")

        # Stars & drifting clouds composited on an RGBA overlay so canvas stays opaque (alpha=255)
        sky_ov = Image.new("RGBA", (W, sky_h), (0, 0, 0, 0))
        sdraw = ImageDraw.Draw(sky_ov, "RGBA")
        stars_alpha = mood["stars_alpha"]
        if stars_alpha > 0:
            for sx_n, sy_n, rad, phase in self._stars:
                sx = (sx_n * W - cam.yaw * 140.0) % W
                sy = sy_n * horizon_y
                twinkle = 0.62 + 0.38 * math.sin(t * 2.4 + phase)
                a = int(stars_alpha * twinkle * clamp(1.0 - sy / (horizon_y * 0.68), 0.0, 1.0))
                if a > 12:
                    sdraw.ellipse(
                        [sx - rad, sy - rad, sx + rad, sy + rad],
                        fill=(242, 246, 255, a),
                    )
        canvas.alpha_composite(sky_ov, (0, 0))

        # Sun / Moon with soft halo
        sun_nx, sun_ny = mood["sun_pos"]
        sun_x = sun_nx * W - (cam.x * 16.0 + cam.yaw * 180.0)
        sun_y = sun_ny * horizon_y + (cam.pitch + 0.10) * 180.0
        self._paste_glow(
            canvas, sun_x, sun_y, 260, 260, mood["sun_glow"], alpha_scale=0.58, power_x10=20
        )
        self._paste_glow(
            canvas, sun_x, sun_y, 118, 118, mood["sun_color"], alpha_scale=0.85, power_x10=16
        )
        sun_ov = Image.new("RGBA", (W, sky_h), (0, 0, 0, 0))
        sodraw = ImageDraw.Draw(sun_ov, "RGBA")
        sun_r = 52
        sodraw.ellipse(
            [sun_x - sun_r, sun_y - sun_r, sun_x + sun_r, sun_y + sun_r],
            fill=(*mood["sun_color"], 244),
        )
        # Soft drifting clouds
        ccol = mood["cloud_color"]
        for cx_n, cy_n, cw, ch, speed in self._clouds:
            cx = ((cx_n + t * speed) % 1.35 - 0.18) * W - (cam.x * 24.0 + cam.yaw * 240.0)
            cy = cy_n * horizon_y
            sodraw.rounded_rectangle(
                [cx - cw * 0.5, cy - ch * 0.5, cx + cw * 0.5, cy + ch * 0.5],
                radius=int(ch * 0.5),
                fill=ccol,
            )
            sodraw.ellipse(
                [cx - cw * 0.32, cy - ch * 0.95, cx + cw * 0.18, cy + ch * 0.35],
                fill=ccol,
            )
            sodraw.ellipse(
                [cx - cw * 0.02, cy - ch * 0.78, cx + cw * 0.36, cy + ch * 0.38],
                fill=ccol,
            )
        canvas.alpha_composite(sun_ov, (0, 0))
        draw = ImageDraw.Draw(canvas, "RGBA")

        # 3 Parallax Mountain / Hill Layers (clean overlapping silhouettes, no flat bands)
        zoom_factor = clamp((-cam.z - 4.0) / 8.0, 0.0, 1.0)
        hill_specs = [
            # (parallax, base_above_horizon, amplitude, freq, seed, color_idx)
            (0.14, 155 - zoom_factor * 14, 88, 0.0034, 0.6, 0),
            (0.30, 92 - zoom_factor * 18, 62, 0.0044, 2.3, 1),
            (0.54, 38 - zoom_factor * 14, 38, 0.0056, 4.2, 2),
        ]
        for pf, base_above, amp, freq, seed, cidx in hill_specs:
            shift = (cam.x * 95.0 + cam.yaw * 880.0) * pf
            col = mood["hills"][cidx]
            rim = lerp_color(col, mood["hill_rim"], 0.42 - cidx * 0.09)
            pts_top: List[Tuple[int, int]] = []
            for sx in range(-20, W + 40, 24):
                wx = (sx + shift) * freq + seed
                ridge_h = (
                    base_above
                    + math.sin(wx) * amp
                    + math.sin(wx * 2.15 + seed * 1.4) * (amp * 0.34)
                    + math.cos(wx * 0.68 - seed) * (amp * 0.22)
                )
                hy = horizon_y - max(14.0 + (2 - cidx) * 18.0, ridge_h)
                pts_top.append((sx, int(hy)))
            poly = [(-20, int(horizon_y + 24))] + pts_top + [(W + 20, int(horizon_y + 24))]
            draw.polygon(poly, fill=(*col, 255))
            # Soft warm rim light along mountain ridge (opaque blended color)
            draw.line(pts_top, fill=(*rim, 255), width=3)

        # Smooth atmospheric mist gradient hugging the horizon (no harsh rectangular steps)
        haze = mood["haze_color"]
        mist_h = 150
        mist_strip = Image.new("RGBA", (1, mist_h), (0, 0, 0, 0))
        mpx = mist_strip.load()
        for my in range(mist_h):
            nf = my / max(1, mist_h - 1)
            # Bell curve peaking near horizon_y
            a = int(92 * (math.sin(nf * math.pi) ** 1.6))
            mpx[0, my] = (haze[0], haze[1], haze[2], a)
        mist_img = mist_strip.resize((W, mist_h), Image.Resampling.BILINEAR)
        canvas.alpha_composite(mist_img, (0, int(horizon_y - mist_h * 0.68)))

        # Ambient magical light bounce on horizon sky during climax
        if state.ambient_glow_boost > 0.02:
            self._paste_glow(
                canvas,
                W * 0.5,
                horizon_y + 20,
                540,
                320,
                (70, 238, 255),
                alpha_scale=0.30 * state.ambient_glow_boost,
                power_x10=20,
            )

    # ------------------------------------------------------------------
    # Ground Plane & Winding 3D Path
    # ------------------------------------------------------------------

    @staticmethod
    def path_center_x(z: float) -> float:
        """Gentle S-curve winding valley path in world coordinates."""
        return 0.42 * math.sin(z * 0.42) + 0.14 * z

    def _draw_ground(
        self, canvas: Image.Image, state: SceneState, horizon_y: float
    ) -> None:
        cam = state.camera
        W, H = self.width, self.height
        draw = ImageDraw.Draw(canvas, "RGBA")

        if self.mode == "grey":
            draw.rectangle([0, int(horizon_y), W, H], fill=(142, 146, 152, 255))
            # Perspective grid lines to clearly show 3D space in grey draft
            for gz in [1.0, 2.5, 4.5, 7.0, 10.5, 16.0]:
                p1 = cam.project(-14.0, 0.0, gz, W, H)
                p2 = cam.project(14.0, 0.0, gz, W, H)
                if p1 and p2:
                    draw.line([(p1[0], p1[1]), (p2[0], p2[1])], fill=(116, 120, 126, 255), width=3)
            for gx in [-4.0, -2.0, 0.0, 2.0, 4.0]:
                p1 = cam.project(gx, 0.0, max(cam.z + 1.0, -4.0), W, H)
                p2 = cam.project(gx, 0.0, 22.0, W, H)
                if p1 and p2:
                    draw.line([(p1[0], p1[1]), (p2[0], p2[1])], fill=(116, 120, 126, 255), width=2)
            return

        mood = MOODS[state.mood]

        # Ground depth gradient from horizon to bottom
        g_top = max(0, int(horizon_y))
        g_h = max(10, H - g_top)
        strip = Image.new("RGBA", (1, g_h))
        px = strip.load()
        for y in range(g_h):
            f = (y / max(1, g_h - 1)) ** 0.72
            col = lerp_color(mood["ground_far"], mood["ground_near"], f)
            px[0, y] = (*col, 255)
        canvas.paste(strip.resize((W, g_h), Image.Resampling.BILINEAR), (0, g_top))

        # Subtle perspective ground terrain bands composited cleanly via RGBA overlay
        band_ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        bdraw = ImageDraw.Draw(band_ov, "RGBA")
        z_bands = [24.0, 16.0, 11.0, 7.6, 5.2, 3.4, 2.0, 0.8, -0.5, -2.2, -4.5]
        for i in range(len(z_bands) - 1):
            if i % 2 == 0:
                continue
            z0, z1 = z_bands[i], z_bands[i + 1]
            if z1 <= cam.z + 0.6:
                continue
            p_fl = cam.project(-22.0, 0.0, z0, W, H)
            p_fr = cam.project(22.0, 0.0, z0, W, H)
            p_nl = cam.project(-22.0, 0.0, z1, W, H)
            p_nr = cam.project(22.0, 0.0, z1, W, H)
            if p_fl and p_fr and p_nl and p_nr:
                bdraw.polygon(
                    [(p_fl[0], p_fl[1]), (p_fr[0], p_fr[1]), (p_nr[0], p_nr[1]), (p_nl[0], p_nl[1])],
                    fill=(*mood["ground_band"], 34),
                )
        canvas.alpha_composite(band_ov)
        draw = ImageDraw.Draw(canvas, "RGBA")

        # Winding perspective dirt path extending dynamically all the way to bottom of frame (opaque alpha=255)
        near_z = cam.z + 0.65
        base_z = [24.0, 17.0, 12.5, 9.2, 6.8, 5.0, 3.6, 2.4, 1.4, 0.5, -0.4, -1.4, -2.6, -4.0, -5.8, -7.8]
        z_steps = [z for z in base_z if z > near_z + 0.25] + [near_z]
        for i in range(len(z_steps) - 1):
            za, zb = z_steps[i], z_steps[i + 1]
            xa = self.path_center_x(za)
            xb = self.path_center_x(zb)
            half_w_a = 0.78 + 0.26 * math.exp(-((za - 0.2) ** 2) / 5.0)
            half_w_b = 0.78 + 0.26 * math.exp(-((zb - 0.2) ** 2) / 5.0)

            pa_l = cam.project(xa - half_w_a, 0.0, za, W, H)
            pa_r = cam.project(xa + half_w_a, 0.0, za, W, H)
            pb_l = cam.project(xb - half_w_b, 0.0, zb, W, H)
            pb_r = cam.project(xb + half_w_b, 0.0, zb, W, H)
            if pa_l and pa_r and pb_l and pb_r:
                depth_f = clamp(1.0 - (zb + 4.0) / 22.0, 0.0, 1.0)
                pcol = lerp_color(mood["path_far"], mood["path_near"], depth_f)
                ecol = lerp_color(mood["ground_far"], mood["path_edge"], depth_f)
                draw.polygon(
                    [(pa_l[0], pa_l[1]), (pa_r[0], pa_r[1]), (pb_r[0], pb_r[1]), (pb_l[0], pb_l[1])],
                    fill=(*pcol, 255),
                )
                w_edge = max(2, int(round(3.5 * depth_f)))
                draw.line([(pa_l[0], pa_l[1]), (pb_l[0], pb_l[1])], fill=(*ecol, 255), width=w_edge)
                draw.line([(pa_r[0], pa_r[1]), (pb_r[0], pb_r[1])], fill=(*ecol, 255), width=w_edge)

        # Soft mist blend along the horizon edge of the ground
        haze = mood["haze_color"]
        g_mist_h = 44
        gm = Image.new("RGBA", (1, g_mist_h), (0, 0, 0, 0))
        gpx = gm.load()
        for y in range(g_mist_h):
            a = int(58 * ((1.0 - y / max(1, g_mist_h - 1)) ** 1.6))
            gpx[0, y] = (haze[0], haze[1], haze[2], a)
        canvas.alpha_composite(gm.resize((W, g_mist_h), Image.Resampling.BILINEAR), (0, g_top))

    # ------------------------------------------------------------------
    # Diorama Props (Z-Sorted)
    # ------------------------------------------------------------------

    def _draw_ground_shadow(
        self,
        draw: ImageDraw.ImageDraw,
        u: float,
        v: float,
        rx: float,
        ry: float,
        state: SceneState,
        offset_x: float = 0.0,
    ) -> None:
        if rx < 2 or ry < 1:
            return
        if self.mode == "grey":
            col = (72, 76, 84, 130)
        else:
            col = MOODS[state.mood]["shadow_rgba"]
        cx = u + offset_x
        canvas = getattr(self, "_active_canvas", None)
        if canvas is not None:
            self._paste_glow(
                canvas,
                cx,
                v,
                rx * 1.18,
                ry * 1.20,
                (col[0], col[1], col[2]),
                alpha_scale=clamp((col[3] / 255.0) * 1.15, 0.0, 0.72),
                power_x10=13,
            )
        else:
            draw.ellipse([cx - rx, v - ry, cx + rx, v + ry], fill=(col[0], col[1], col[2], 255))

    def _draw_prop(
        self,
        canvas: Image.Image,
        draw: ImageDraw.ImageDraw,
        prop: PropSpec,
        proj: Tuple[float, float, float, float],
        state: SceneState,
    ) -> None:
        u, v, scale, _ = proj
        s = scale * prop.size
        if s < 5:
            return

        if prop.kind == "tree":
            self._draw_ground_shadow(draw, u, v, s * 0.48, s * 0.14, state, offset_x=-s * 0.12)
            if self.mode == "grey":
                # Primitive blockout cylinder trunk + cone canopy
                tw = s * 0.12
                th = s * 0.65
                draw.rectangle([u - tw, v - th, u + tw, v], fill=(115, 118, 124, 255), outline=(65, 68, 74, 255), width=2)
                draw.polygon(
                    [(u, v - s * 1.95), (u - s * 0.52, v - th * 0.85), (u + s * 0.52, v - th * 0.85)],
                    fill=(166, 170, 176, 255),
                    outline=(70, 74, 80, 255),
                )
                return

            mood = MOODS[state.mood]
            outline = (20, 22, 34, 255)
            ow = max(2, int(round(s * 0.024)))
            # Trunk
            tw = s * 0.10
            th = s * 0.72
            draw.polygon(
                [(u - tw * 1.15, v), (u + tw * 1.15, v), (u + tw * 0.75, v - th), (u - tw * 0.75, v - th)],
                fill=(*mood["tree_trunk"], 255),
                outline=outline,
            )
            # 3-tiered diorama pine/stylized tree canopy
            tiers = [
                (0.55, 1.18, 0.56),
                (0.92, 1.56, 0.44),
                (1.28, 1.92, 0.31),
            ]
            for base_h, top_h, half_w in tiers:
                y_base = v - s * base_h
                y_top = v - s * top_h
                # Full silhouette
                draw.polygon(
                    [(u, y_top), (u - s * half_w, y_base), (u + s * half_w, y_base)],
                    fill=(*mood["tree_leaves"], 255),
                    outline=outline,
                )
                # Warm sun-lit right facet
                draw.polygon(
                    [(u, y_top), (u + s * half_w * 0.14, y_base), (u + s * half_w, y_base)],
                    fill=(*mood["tree_leaves_hi"], 220),
                )
                draw.line([(u, y_top), (u - s * half_w, y_base)], fill=outline, width=ow)
                draw.line([(u, y_top), (u + s * half_w, y_base)], fill=outline, width=ow)
                draw.line([(u - s * half_w, y_base), (u + s * half_w, y_base)], fill=outline, width=ow)

        elif prop.kind == "rock":
            self._draw_ground_shadow(draw, u, v, s * 0.50, s * 0.14, state, offset_x=-s * 0.08)
            pts = [
                (u - s * 0.44, v),
                (u - s * 0.36, v - s * 0.34),
                (u - s * 0.04, v - s * 0.48),
                (u + s * 0.34, v - s * 0.30),
                (u + s * 0.44, v),
            ]
            if self.mode == "grey":
                draw.polygon(pts, fill=(154, 158, 164, 255), outline=(72, 76, 82, 255))
                return
            mood = MOODS[state.mood]
            outline = (22, 24, 36, 255)
            draw.polygon(pts, fill=(*mood["rock_base"], 255))
            # Lit right facet & shaded left facet
            draw.polygon(
                [pts[2], pts[3], pts[4], (u + s * 0.04, v)],
                fill=(*mood["rock_hi"], 235),
            )
            draw.polygon(
                [pts[0], pts[1], pts[2], (u - s * 0.06, v)],
                fill=(*mood["rock_dark"], 175),
            )
            ow = max(2, int(round(s * 0.03)))
            draw.line(pts + [pts[0]], fill=outline, width=ow)

        elif prop.kind == "signpost":
            self._draw_ground_shadow(draw, u, v, s * 0.24, s * 0.08, state, offset_x=-s * 0.08)
            post_h = s * 1.05
            pw = max(3, s * 0.055)
            if self.mode == "grey":
                draw.rectangle([u - pw, v - post_h, u + pw, v], fill=(128, 130, 134, 255), outline=(65, 68, 74, 255))
                draw.rectangle([u - s * 0.42, v - post_h * 0.92, u + s * 0.42, v - post_h * 0.62], fill=(168, 170, 174, 255), outline=(65, 68, 74, 255))
                return
            outline = (24, 22, 32, 255)
            ow = max(2, int(round(s * 0.025)))
            # Wooden pole
            draw.rectangle([u - pw, v - post_h, u + pw, v], fill=(116, 78, 52, 255), outline=outline, width=ow)
            # Wooden sign board tilted slightly
            bw, bh = s * 0.46, s * 0.24
            by = v - post_h * 0.78
            board = [
                (u - bw, by - bh * 0.45),
                (u + bw * 0.84, by - bh * 0.56),
                (u + bw * 1.08, by),
                (u + bw * 0.84, by + bh * 0.52),
                (u - bw, by + bh * 0.46),
            ]
            draw.polygon(board, fill=(168, 120, 78, 255), outline=outline)
            draw.line(board + [board[0]], fill=outline, width=ow)
            label = prop.extra.get("label", "ZONA 0")
            fsize = max(10, int(round(s * 0.14)))
            if fsize >= 11:
                font = self._font(self.bold_font_path, fsize)
                draw.text((u - bw * 0.68, by - fsize * 0.55), label, font=font, fill=(44, 28, 20, 235))

        elif prop.kind == "grass":
            if self.mode == "grey":
                draw.rectangle([u - s * 0.15, v - s * 0.22, u + s * 0.15, v], fill=(134, 138, 144, 220))
                return
            mood = MOODS[state.mood]
            blade_col = mood["tree_leaves_hi"]
            sway = math.sin(state.time_sec * 2.2 + prop.x * 1.9) * s * 0.08
            bw = max(2, int(round(s * 0.05)))
            for dx_b, h_b in [(-0.18, 0.30), (0.0, 0.40), (0.18, 0.28)]:
                draw.line(
                    [(u + s * dx_b * 0.5, v), (u + s * dx_b + sway, v - s * h_b)],
                    fill=(*blade_col, 235),
                    width=bw,
                )
            if prop.extra.get("flower"):
                fr = max(2, s * 0.065)
                fx = u + sway * 0.9
                fy = v - s * 0.40
                draw.ellipse([fx - fr, fy - fr, fx + fr, fy + fr], fill=(244, 114, 96, 240))

        elif prop.kind == "artifact":
            self._draw_artifact(canvas, prop, state)

    def _draw_artifact(
        self, canvas: Image.Image, prop: PropSpec, state: SceneState
    ) -> None:
        cam = state.camera
        W, H = self.width, self.height
        t = state.time_sec
        extra = prop.extra
        hover_y = extra.get("hover_y", 0.24)
        intensity = extra.get("intensity", 1.0)
        shockwave = extra.get("shockwave", 0.0)   # 0..1 expanding ring
        beam = extra.get("beam", 0.0)             # 0..1 vertical light pillar

        p_ground = cam.project(prop.x, 0.0, prop.z, W, H)
        p_obj = cam.project(prop.x, hover_y, prop.z, W, H)
        if not p_ground or not p_obj:
            return

        gu, gv, gscale, _ = p_ground
        ou, ov, oscale, _ = p_obj
        s = oscale * prop.size
        pulse = 0.88 + 0.12 * math.sin(t * 4.8)

        draw = ImageDraw.Draw(canvas, "RGBA")

        if self.mode == "grey":
            # Grey draft placeholder: simple diamond block + ground circle
            self._draw_ground_shadow(draw, gu, gv, gscale * 0.36, gscale * 0.11, state)
            pts = [
                (ou, ov - s * 0.48),
                (ou + s * 0.30, ov),
                (ou, ov + s * 0.42),
                (ou - s * 0.30, ov),
            ]
            draw.polygon(pts, fill=(190, 224, 230, 255), outline=(60, 74, 80, 255))
            return

        # Ground crater / cracks around artifact
        cr_rx = gscale * 0.46
        cr_ry = gscale * 0.14
        draw.ellipse(
            [gu - cr_rx, gv - cr_ry, gu + cr_rx, gv + cr_ry],
            fill=(34, 32, 46, 175),
            outline=(22, 24, 36, 180),
            width=max(2, int(gscale * 0.014)),
        )
        # Cyan glow cast onto ground
        self._paste_glow(
            canvas,
            gu,
            gv,
            gscale * (0.95 + 0.65 * intensity) * pulse,
            gscale * (0.34 + 0.24 * intensity) * pulse,
            (58, 240, 255),
            alpha_scale=clamp(0.55 * intensity, 0.0, 0.92),
            power_x10=18,
        )

        # Expanding shockwave ring on ground when touched
        if 0.01 < shockwave < 0.99:
            draw = ImageDraw.Draw(canvas, "RGBA")
            ring_r = gscale * (0.45 + shockwave * 3.8)
            ring_ry = ring_r * 0.30
            ring_alpha = int(235 * ((1.0 - shockwave) ** 1.3))
            ring_w = max(3, int(round((1.0 - shockwave) * 16)))
            draw.ellipse(
                [gu - ring_r, gv - ring_ry, gu + ring_r, gv + ring_ry],
                outline=(140, 252, 255, ring_alpha),
                width=ring_w,
            )
            inner_r = ring_r * 0.72
            draw.ellipse(
                [gu - inner_r, gv - inner_r * 0.30, gu + inner_r, gv + inner_r * 0.30],
                outline=(255, 232, 138, int(ring_alpha * 0.65)),
                width=max(2, ring_w // 2),
            )

        # Soft volumetric vertical light glow during climax (feathered horizontally & vertically)
        if beam > 0.02:
            # Soft tall cyan halo stretching upward from ground through crystal
            self._paste_glow(
                canvas,
                ou,
                ov - s * 1.6,
                s * (1.25 + 0.55 * beam),
                H * (0.34 + 0.16 * beam),
                (64, 236, 255),
                alpha_scale=0.38 * beam,
                power_x10=24,
            )
            # Subtle inner light shaft fading upward smoothly
            self._paste_glow(
                canvas,
                ou,
                ov - s * 0.9,
                s * (0.45 + 0.22 * beam),
                H * (0.28 + 0.10 * beam),
                (215, 255, 255),
                alpha_scale=0.42 * beam,
                power_x10=26,
            )
            # Soft warm-cyan light column connecting ground to floating crystal
            self._paste_glow(
                canvas,
                ou,
                (ov + gv) * 0.5,
                s * 0.65,
                max(20.0, abs(gv - ov) * 0.72),
                (110, 248, 255),
                alpha_scale=0.36 * beam,
                power_x10=20,
            )

        # Layered radial aura around crystal
        aura_r = s * (1.25 + 0.85 * intensity) * pulse
        self._paste_glow(
            canvas, ou, ov, aura_r * 1.45, aura_r * 1.45, (48, 224, 255), alpha_scale=0.52 * min(1.35, intensity), power_x10=22
        )
        self._paste_glow(
            canvas, ou, ov, aura_r * 0.72, aura_r * 0.72, (230, 255, 255), alpha_scale=0.70 * min(1.25, intensity), power_x10=16
        )

        # Faceted hexagonal crystal geometry (rotates gently)
        draw = ImageDraw.Draw(canvas, "RGBA")
        spin = math.sin(t * 2.2) * 0.14
        top_pt = (ou + s * spin * 0.35, ov - s * 0.54)
        bot_pt = (ou - s * spin * 0.35, ov + s * 0.48)
        mid_l = (ou - s * 0.34, ov - s * 0.04)
        mid_r = (ou + s * 0.34, ov - s * 0.04)
        mid_c = (ou + s * spin * 0.85, ov + s * 0.02)

        # Left facet (cool cyan-blue)
        draw.polygon([top_pt, mid_l, bot_pt, mid_c], fill=(38, 198, 232, 250))
        # Right facet (bright glowing cyan-white)
        draw.polygon([top_pt, mid_c, bot_pt, mid_r], fill=(154, 250, 255, 252))
        # Bright specular upper core
        draw.polygon(
            [
                top_pt,
                (lerp(top_pt[0], mid_l[0], 0.45), lerp(top_pt[1], mid_l[1], 0.45)),
                mid_c,
                (lerp(top_pt[0], mid_r[0], 0.55), lerp(top_pt[1], mid_r[1], 0.55)),
            ],
            fill=(242, 255, 255, 245),
        )
        # Crisp dark-cyan outline
        ow = max(2, int(round(s * 0.032)))
        draw.line([top_pt, mid_r, bot_pt, mid_l, top_pt], fill=(16, 46, 68, 255), width=ow)
        draw.line([top_pt, mid_c, bot_pt], fill=(225, 255, 255, 210), width=max(1, ow // 2))

        # Orbiting / rising glowing particles
        p_count = int(12 + 24 * clamp(intensity - 0.5, 0.0, 1.2))
        for ang, rad_base, spd, ph in self._dust_particles[:p_count]:
            cycle = (t * spd + ph) % 1.0
            a_now = ang + t * (0.9 + beam * 1.4)
            r_now = rad_base * (0.55 + beam * 0.95) * (0.65 + 0.5 * cycle)
            px_w = prop.x + math.cos(a_now) * r_now
            pz_w = prop.z + math.sin(a_now) * r_now * 0.5
            py_w = hover_y - 0.15 + cycle * (1.2 + beam * 2.4)
            pp = cam.project(px_w, py_w, pz_w, W, H)
            if pp:
                pu, pv, ps, _ = pp
                pr = max(2.2, ps * (0.032 + 0.018 * math.sin(ph + t * 5.0)))
                pa = int(255 * math.sin(cycle * math.pi) * clamp(intensity, 0.4, 1.0))
                pcol = (255, 244, 178, pa) if int(ph * 10) % 3 == 0 else (142, 252, 255, pa)
                draw.ellipse([pu - pr, pv - pr, pu + pr, pv + pr], fill=pcol)

    # ------------------------------------------------------------------
    # Stickman 2D-in-3D Character Renderer
    # ------------------------------------------------------------------

    def _draw_stickman(
        self,
        canvas: Image.Image,
        draw: ImageDraw.ImageDraw,
        ch: StickmanSpec,
        proj: Tuple[float, float, float, float],
        state: SceneState,
    ) -> None:
        u, v, scale, _ = proj
        if scale < 16:
            return

        # Ground contact shadow right at (ch.x, 0, ch.z)
        ground_proj = state.camera.project(ch.x, 0.0, ch.z, self.width, self.height)
        if ground_proj:
            gu, gv, gscale, _ = ground_proj
            lift_shrink = clamp(1.0 - ch.y * 0.25, 0.45, 1.0)
            self._draw_ground_shadow(
                draw,
                gu,
                gv,
                gscale * 0.34 * lift_shrink,
                gscale * 0.105 * lift_shrink,
                state,
                offset_x=-gscale * 0.06,
            )

        # Proportions (Segment Zero style: oversized round head + compact torso + stick limbs)
        f = 1.0 if ch.facing >= 0 else -1.0
        p = ch.phase
        bob = 0.0
        lean = 0.0
        crouch = 0.0

        # Pose kinematics
        l_leg_ang = -0.14
        r_leg_ang = 0.14
        l_knee_bend = 0.05
        r_knee_bend = 0.05
        l_arm = (-0.32, 0.36)   # (upper_dx, upper_dy) in body units
        l_hand = (-0.42, 0.68)
        r_arm = (0.32, 0.36)
        r_hand = (0.42, 0.68)
        head_tilt = 0.0

        if ch.pose == "idle":
            bob = math.sin(p * 2.6) * 0.025
            l_arm = (-0.28 * f, 0.32)
            l_hand = (-0.34 * f, 0.62 + bob)
            r_arm = (0.28 * f, 0.32)
            r_hand = (0.34 * f, 0.62 + bob)

        elif ch.pose in ("walk", "run"):
            spd = 1.25 if ch.pose == "run" else 1.0
            stride = math.sin(p)
            bob = abs(math.cos(p)) * (0.095 if ch.pose == "run" else 0.06)
            lean = (0.16 if ch.pose == "run" else 0.07) * f
            amp = 0.56 if ch.pose == "run" else 0.42
            l_leg_ang = stride * amp
            r_leg_ang = -stride * amp
            l_knee_bend = max(0.0, -stride) * 0.32
            r_knee_bend = max(0.0, stride) * 0.32
            arm_sw = -stride * (0.48 if ch.pose == "run" else 0.34)
            l_arm = (arm_sw * 0.65, 0.30)
            l_hand = (arm_sw * 1.15 + 0.12 * f, 0.55 - abs(arm_sw) * 0.25)
            r_arm = (-arm_sw * 0.65, 0.30)
            r_hand = (-arm_sw * 1.15 + 0.12 * f, 0.55 - abs(arm_sw) * 0.25)
            _ = spd

        elif ch.pose == "surprised":
            bob = 0.08 * math.sin(p * 1.2)
            lean = -0.14 * f
            l_leg_ang = -0.26
            r_leg_ang = 0.26
            l_arm = (-0.42 * f, 0.08)
            l_hand = (-0.54 * f, -0.22)
            r_arm = (0.42 * f, 0.05)
            r_hand = (0.58 * f, -0.26)
            head_tilt = -0.06 * f

        elif ch.pose == "point":
            lean = 0.14 * f
            crouch = 0.06
            l_arm = (-0.28 * f, 0.34)
            l_hand = (-0.34 * f, 0.62)
            r_arm = (0.42 * f, 0.18)
            r_hand = (0.86 * f, 0.32)

        elif ch.pose == "wave":
            lean = -0.04 * f
            w = math.sin(p * 1.8) * 0.22
            l_arm = (-0.34 * f, 0.32)
            l_hand = (-0.40 * f, 0.62)
            r_arm = (0.40 * f, -0.08)
            r_hand = ((0.56 + w) * f, -0.52)

        elif ch.pose == "inspect":
            lean = 0.28 * f
            crouch = 0.22
            l_leg_ang = -0.28
            r_leg_ang = 0.24
            l_knee_bend = 0.24
            r_knee_bend = 0.24
            l_arm = (-0.24 * f, 0.32)
            l_hand = (-0.12 * f, 0.64)
            r_arm = (0.36 * f, 0.28)
            r_hand = (0.64 * f, 0.56)

        elif ch.pose == "reach":
            lean = 0.32 * f
            crouch = 0.24
            l_leg_ang = -0.30
            r_leg_ang = 0.26
            l_knee_bend = 0.25
            r_knee_bend = 0.22
            l_arm = (-0.26 * f, 0.30)
            l_hand = (-0.20 * f, 0.62)
            r_arm = (0.48 * f, 0.28)
            r_hand = (0.94 * f, 0.52)

        elif ch.pose == "amazed":
            bob = 0.03 * math.sin(p * 2.2)
            lean = -0.08 * f
            l_leg_ang = -0.20
            r_leg_ang = 0.20
            l_arm = (-0.42 * f, -0.02)
            l_hand = (-0.56 * f, -0.44 + bob)
            r_arm = (0.44 * f, -0.04)
            r_hand = (0.62 * f, -0.46 + bob)
            head_tilt = -0.14 * f

        # Screen-space anchors in unit = scale (1 world unit height ~ 1.48 total character height)
        hip_x = u + lean * scale * 0.25
        hip_y = v - scale * (0.58 - crouch * 0.35 + bob)
        shoulder_x = hip_x + lean * scale * 0.42
        shoulder_y = hip_y - scale * 0.44
        head_r = scale * 0.275
        head_x = shoulder_x + lean * scale * 0.18 + head_tilt * scale * 0.15
        head_y = shoulder_y - head_r * 1.06

        limb_w = max(3, int(round(scale * 0.056)))
        out_w = max(3, int(round(scale * 0.038)))
        outline_col = (18, 20, 30, 255)

        if self.mode == "grey":
            # Grey draft blockout character
            grey_limb = (62, 66, 74, 255)
            grey_fill = (206, 210, 216, 255)
            # Legs
            for ang in (l_leg_ang, r_leg_ang):
                fx = hip_x + math.sin(ang) * scale * 0.54
                draw.line([(hip_x, hip_y), (fx, v)], fill=grey_limb, width=limb_w)
            # Body block
            draw.rounded_rectangle(
                [shoulder_x - scale * 0.17, shoulder_y, hip_x + scale * 0.17, hip_y + scale * 0.06],
                radius=int(scale * 0.08),
                fill=(158, 162, 170, 255),
                outline=grey_limb,
                width=max(2, out_w),
            )
            # Arms
            draw.line([(shoulder_x, shoulder_y + scale * 0.08), (shoulder_x + l_hand[0] * scale * 0.6, shoulder_y + l_hand[1] * scale * 0.6)], fill=grey_limb, width=limb_w)
            draw.line([(shoulder_x, shoulder_y + scale * 0.08), (shoulder_x + r_hand[0] * scale * 0.6, shoulder_y + r_hand[1] * scale * 0.6)], fill=grey_limb, width=limb_w)
            # Head sphere
            draw.ellipse([head_x - head_r, head_y - head_r, head_x + head_r, head_y + head_r], fill=grey_fill, outline=grey_limb, width=max(2, out_w))
            return

        # --- Helper to draw articulated limb ---
        def draw_leg(hip_dx: float, ang: float, knee_bend: float) -> None:
            hx = hip_x + hip_dx * scale
            hy = hip_y
            leg_len = max(10.0, v - hy)
            fx = hx + math.sin(ang) * scale * 0.52
            fy = v - max(0.0, knee_bend * scale * 0.14)
            kx = lerp(hx, fx, 0.52) + (knee_bend * 0.35 + 0.05) * f * scale
            ky = lerp(hy, fy, 0.48) - knee_bend * scale * 0.08
            draw.line([(hx, hy), (kx, ky), (fx, fy)], fill=outline_col, width=limb_w, joint="curve")
            # Simple rounded shoe/foot
            fr = limb_w * 0.72
            draw.ellipse([fx - fr, fy - fr * 0.8, fx + fr * (1.5 if f > 0 else 1.0), fy + fr * 0.6], fill=outline_col)

        def draw_arm(sh_dx: float, elb: Tuple[float, float], hnd: Tuple[float, float]) -> None:
            sx = shoulder_x + sh_dx * scale
            sy = shoulder_y + scale * 0.08
            ex = sx + elb[0] * scale * 0.62
            ey = sy + elb[1] * scale * 0.62
            hx = sx + hnd[0] * scale * 0.62
            hy = sy + hnd[1] * scale * 0.62
            draw.line([(sx, sy), (ex, ey), (hx, hy)], fill=outline_col, width=limb_w, joint="curve")
            hr = max(3.5, scale * 0.052)
            draw.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=(255, 250, 240, 255), outline=outline_col, width=max(2, out_w - 1))

        # Back arm & legs
        draw_arm(-0.10 * f, l_arm, l_hand)
        draw_leg(-0.08, l_leg_ang, l_knee_bend)
        draw_leg(0.08, r_leg_ang, r_knee_bend)

        # Compact tunic / bean torso (easy visual character distinction!)
        tunic = ch.tunic_color
        if ch.glow_strength > 0.02:
            tunic = lerp_color(tunic, ch.glow_tint, ch.glow_strength * 0.32)
        tunic_shade = lerp_color(tunic, (22, 24, 42), 0.28)
        tw_top = scale * 0.165
        tw_bot = scale * 0.215
        torso_poly = [
            (shoulder_x - tw_top, shoulder_y + scale * 0.02),
            (shoulder_x + tw_top, shoulder_y + scale * 0.02),
            (hip_x + tw_bot, hip_y + scale * 0.08),
            (hip_x - tw_bot, hip_y + scale * 0.08),
        ]
        draw.polygon(torso_poly, fill=(*tunic, 255))
        # Subtle shadow side on torso
        draw.polygon(
            [
                torso_poly[0],
                (lerp(torso_poly[0][0], torso_poly[1][0], 0.36), torso_poly[0][1]),
                (lerp(torso_poly[3][0], torso_poly[2][0], 0.36), torso_poly[3][1]),
                torso_poly[3],
            ],
            fill=(*tunic_shade, 170),
        )
        draw.line(torso_poly + [torso_poly[0]], fill=outline_col, width=out_w, joint="curve")

        # Optional scarf around neck
        if ch.scarf:
            sc_y = shoulder_y + scale * 0.03
            draw.rounded_rectangle(
                [shoulder_x - tw_top * 1.15, sc_y - scale * 0.055, shoulder_x + tw_top * 1.15, sc_y + scale * 0.065],
                radius=max(2, int(scale * 0.04)),
                fill=(*ch.accent_color, 255),
                outline=outline_col,
                width=max(2, out_w - 1),
            )
            # Trailing scarf tail
            tail_w = math.sin(state.time_sec * 4.0 + ch.x) * scale * 0.04
            tail = [
                (shoulder_x - f * tw_top * 0.65, sc_y + scale * 0.04),
                (shoulder_x - f * tw_top * 0.15, sc_y + scale * 0.04),
                (shoulder_x - f * tw_top * 0.85 + tail_w, sc_y + scale * 0.26),
                (shoulder_x - f * tw_top * 1.35 + tail_w, sc_y + scale * 0.22),
            ]
            draw.polygon(tail, fill=(*ch.accent_color, 255), outline=outline_col)

        # Front arm
        draw_arm(0.10 * f, r_arm, r_hand)

        # Head (Segment Zero crisp oversized round cartoon head)
        head_fill = (255, 252, 245)
        if ch.glow_strength > 0.02:
            head_fill = lerp_color(head_fill, ch.glow_tint, ch.glow_strength * 0.26)
        draw.ellipse(
            [head_x - head_r, head_y - head_r, head_x + head_r, head_y + head_r],
            fill=(*head_fill, 255),
        )
        # Rim light crescent facing glowing object
        if ch.glow_strength > 0.08:
            rim_side = 1 if f > 0 else -1
            rim_a = int(170 * clamp(ch.glow_strength, 0.0, 1.0))
            draw.arc(
                [head_x - head_r * 0.90, head_y - head_r * 0.90, head_x + head_r * 0.90, head_y + head_r * 0.90],
                start=-55 if rim_side > 0 else 125,
                end=55 if rim_side > 0 else 235,
                fill=(*ch.glow_tint, rim_a),
                width=max(3, int(round(scale * 0.045))),
            )
        draw.ellipse(
            [head_x - head_r, head_y - head_r, head_x + head_r, head_y + head_r],
            outline=outline_col,
            width=out_w,
        )

        # Expressive Face (large white oval eyes + directional pupils + eyebrows + mouth)
        face_cx = head_x + f * head_r * 0.22
        eye_y = head_y - head_r * 0.06
        eye_sep = head_r * 0.34
        eye_rx = head_r * (0.21 if ch.expression in ("surprised", "amazed") else 0.17)
        eye_ry = head_r * (0.28 if ch.expression in ("surprised", "amazed") else 0.22)

        for ex in (face_cx - eye_sep * 0.55, face_cx + eye_sep * 0.55):
            draw.ellipse(
                [ex - eye_rx, eye_y - eye_ry, ex + eye_rx, eye_y + eye_ry],
                fill=(255, 255, 255, 255),
                outline=outline_col,
                width=max(2, out_w - 1),
            )
            pr = max(2.2, eye_rx * 0.44)
            px = ex + ch.look_x * eye_rx * 0.42
            py = eye_y + ch.look_y * eye_ry * 0.42
            draw.ellipse([px - pr, py - pr, px + pr, py + pr], fill=outline_col)
            # Tiny specular catchlight
            sp_r = max(1.2, pr * 0.34)
            draw.ellipse([px - pr * 0.45, py - pr * 0.45, px - pr * 0.45 + sp_r, py - pr * 0.45 + sp_r], fill=(255, 255, 255, 240))

        # Round glasses (for Stickman B, sleek thin rim)
        if ch.glasses:
            gr = head_r * 0.25
            gx1 = face_cx - eye_sep * 0.58
            gx2 = face_cx + eye_sep * 0.58
            gw = max(2, int(round(scale * 0.016)))
            draw.ellipse([gx1 - gr, eye_y - gr, gx1 + gr, eye_y + gr], outline=(28, 34, 52, 235), width=gw)
            draw.ellipse([gx2 - gr, eye_y - gr, gx2 + gr, eye_y + gr], outline=(28, 34, 52, 235), width=gw)
            draw.line([(gx1 + gr * 0.90, eye_y), (gx2 - gr * 0.90, eye_y)], fill=(28, 34, 52, 235), width=gw)

        # Eyebrows
        brow_w = max(2, int(round(scale * 0.026)))
        brow_lift = head_r * (0.42 if ch.expression in ("surprised", "amazed") else 0.32)
        for idx, ex in enumerate((face_cx - eye_sep * 0.55, face_cx + eye_sep * 0.55)):
            by = eye_y - brow_lift
            slope = (0.06 if idx == 0 else -0.06) * head_r if ch.expression == "curious" else 0.0
            draw.line(
                [(ex - eye_rx * 0.9, by - slope), (ex + eye_rx * 0.9, by + slope)],
                fill=outline_col,
                width=brow_w,
            )

        # Mouth
        my = head_y + head_r * 0.38
        mw = head_r * 0.26
        if ch.expression in ("surprised", "amazed"):
            mr = head_r * (0.17 if ch.expression == "surprised" else 0.21)
            draw.ellipse(
                [face_cx - mr * 0.82, my - mr, face_cx + mr * 0.82, my + mr],
                fill=(44, 30, 42, 255),
                outline=outline_col,
                width=max(2, out_w - 1),
            )
        elif ch.expression == "speaking":
            open_h = head_r * (0.10 + 0.09 * abs(math.sin(state.time_sec * 12.0)))
            draw.rounded_rectangle(
                [face_cx - mw * 0.85, my - open_h * 0.6, face_cx + mw * 0.85, my + open_h],
                radius=max(2, int(open_h * 0.6)),
                fill=(44, 30, 42, 255),
                outline=outline_col,
                width=max(2, out_w - 1),
            )
        elif ch.expression == "happy":
            draw.arc(
                [face_cx - mw, my - mw * 0.7, face_cx + mw, my + mw * 0.7],
                start=15,
                end=165,
                fill=outline_col,
                width=brow_w,
            )
        elif ch.expression == "curious":
            draw.line([(face_cx - mw * 0.65, my), (face_cx + mw * 0.65, my - head_r * 0.06)], fill=outline_col, width=brow_w)
        else:
            draw.arc(
                [face_cx - mw * 0.7, my - mw * 0.4, face_cx + mw * 0.7, my + mw * 0.4],
                start=15,
                end=165,
                fill=outline_col,
                width=brow_w,
            )

        # Hat / Accessory
        if ch.hat == "beanie":
            hat_col = lerp_color(ch.tunic_color, (24, 16, 22), 0.22)
            draw.pieslice(
                [head_x - head_r * 1.04, head_y - head_r * 1.12, head_x + head_r * 1.04, head_y + head_r * 0.35],
                start=185,
                end=355,
                fill=(*hat_col, 255),
                outline=outline_col,
                width=out_w,
            )
            # Folded cuff
            draw.rounded_rectangle(
                [head_x - head_r * 1.06, head_y - head_r * 0.54, head_x + head_r * 1.06, head_y - head_r * 0.26],
                radius=max(3, int(head_r * 0.14)),
                fill=(*ch.accent_color, 255),
                outline=outline_col,
                width=out_w,
            )
            # Pom-pom
            pr = head_r * 0.22
            draw.ellipse(
                [head_x - pr, head_y - head_r * 1.24 - pr, head_x + pr, head_y - head_r * 1.24 + pr],
                fill=(*ch.accent_color, 255),
                outline=outline_col,
                width=max(2, out_w - 1),
            )
        elif ch.hat == "cap":
            cap_col = lerp_color(ch.tunic_color, (20, 28, 48), 0.26)
            draw.pieslice(
                [head_x - head_r * 1.04, head_y - head_r * 1.06, head_x + head_r * 1.04, head_y + head_r * 0.32],
                start=185,
                end=355,
                fill=(*cap_col, 255),
                outline=outline_col,
                width=out_w,
            )
            # Visor pointing in facing direction
            vx0 = head_x + f * head_r * 0.15
            vx1 = head_x + f * head_r * 1.42
            vy = head_y - head_r * 0.34
            draw.polygon(
                [(vx0, vy - head_r * 0.10), (vx1, vy + head_r * 0.04), (vx0, vy + head_r * 0.14)],
                fill=(*ch.accent_color, 255),
                outline=outline_col,
            )

        # Comic reaction indicator ("!" or "?") above head
        if ch.alert_symbol:
            fsize = max(18, int(round(scale * 0.34)))
            afont = self._font(self.bold_font_path, fsize)
            ax = head_x + f * head_r * 0.35
            ay = head_y - head_r * 1.95
            draw.text(
                (ax, ay),
                ch.alert_symbol,
                font=afont,
                fill=(255, 224, 72, 255),
                anchor="mm",
                stroke_width=max(3, fsize // 9),
                stroke_fill=(18, 20, 30, 255),
            )

    # ------------------------------------------------------------------
    # Title Card & Segment Zero Captions
    # ------------------------------------------------------------------

    def _draw_title_card(
        self, canvas: Image.Image, card: TitleCardSpec, t: float
    ) -> None:
        if t < 0.0 or t > card.duration:
            return
        W, H = self.width, self.height
        fade_in = smoothstep(t / 0.25)
        fade_out = 1.0 - smoothstep((t - (card.duration - 0.38)) / 0.38)
        alpha = clamp(fade_in * fade_out, 0.0, 1.0)
        if alpha <= 0.01:
            return

        overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay, "RGBA")

        # Subtle top/center dark readability scrim
        scrim_a = int(112 * alpha)
        draw.rounded_rectangle(
            [74, 340, W - 74, 725],
            radius=36,
            fill=(14, 18, 36, scrim_a),
            outline=(118, 232, 255, int(130 * alpha)),
            width=3,
        )

        # Pill badge
        b_font = self._font(self.bold_font_path, 30)
        bx0, by0, bx1, by1 = 230, 382, W - 230, 440
        draw.rounded_rectangle(
            [bx0, by0, bx1, by1],
            radius=28,
            fill=(44, 188, 214, int(210 * alpha)),
        )
        draw.text(
            (W * 0.5, (by0 + by1) * 0.5),
            card.badge,
            font=b_font,
            fill=(12, 20, 32, int(255 * alpha)),
            anchor="mm",
        )

        # Main title
        t_font = self._font(self.bold_font_path, 74)
        slide = (1.0 - fade_in) * 22.0
        ty = 528 + slide
        draw.text(
            (W * 0.5, ty + 7),
            card.title,
            font=t_font,
            fill=(8, 10, 20, int(190 * alpha)),
            anchor="mm",
        )
        draw.text(
            (W * 0.5, ty),
            card.title,
            font=t_font,
            fill=(255, 255, 255, int(255 * alpha)),
            anchor="mm",
            stroke_width=7,
            stroke_fill=(14, 16, 28, int(255 * alpha)),
        )

        # Accent bar
        bar_w = int(180 * fade_in)
        draw.rounded_rectangle(
            [W * 0.5 - bar_w, 594, W * 0.5 + bar_w, 602],
            radius=4,
            fill=(255, 217, 61, int(245 * alpha)),
        )

        # Subtitle
        s_font = self._font(self.bold_font_path, 36)
        draw.text(
            (W * 0.5, 654),
            card.subtitle,
            font=s_font,
            fill=(220, 238, 252, int(245 * alpha)),
            anchor="mm",
            stroke_width=4,
            stroke_fill=(12, 16, 28, int(220 * alpha)),
        )

        canvas.alpha_composite(overlay)

    def _draw_caption(
        self, canvas: Image.Image, beat: CaptionBeat, elapsed: float
    ) -> None:
        W, H = self.width, self.height
        dur = max(0.2, beat.end - beat.start)
        pop = smoothstep(elapsed / 0.14)
        fade_out = 1.0 - smoothstep((elapsed - (dur - 0.12)) / 0.12)
        alpha = clamp(pop * fade_out, 0.0, 1.0)
        if alpha <= 0.01:
            return

        overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay, "RGBA")

        font_size = 74
        font = self._font(self.bold_font_path, font_size)
        line_h = 88
        n_lines = len(beat.lines)
        base_y = int(H * 0.785) - (n_lines - 1) * (line_h // 2) + int((1.0 - pop) * 16)

        for idx, line in enumerate(beat.lines):
            ly = base_y + idx * line_h
            # Drop shadow for crisp separation over lit ground/sky
            draw.text(
                (W * 0.5, ly + 8),
                line,
                font=font,
                fill=(8, 10, 18, int(195 * alpha)),
                anchor="mm",
                stroke_width=8,
                stroke_fill=(8, 10, 18, int(175 * alpha)),
            )
            # Bold foreground caption with thick black outline
            draw.text(
                (W * 0.5, ly),
                line,
                font=font,
                fill=(beat.color[0], beat.color[1], beat.color[2], int(255 * alpha)),
                anchor="mm",
                stroke_width=8,
                stroke_fill=(12, 14, 22, int(255 * alpha)),
            )

        canvas.alpha_composite(overlay)

    # ------------------------------------------------------------------
    # Full Frame Render Pipeline
    # ------------------------------------------------------------------

    def render_frame(self, state: SceneState) -> Image.Image:
        W, H = self.width, self.height
        canvas = Image.new("RGBA", (W, H), (18, 22, 42, 255))
        self._active_canvas = canvas
        horizon_y = clamp(state.camera.horizon_y(H), H * 0.24, H * 0.62)

        # 1. Sky + Sun/Moon + Clouds + 3 Parallax Hill Layers
        self._draw_sky_and_hills(canvas, state, horizon_y)

        # 2. Perspective Ground Plane & Winding Path
        self._draw_ground(canvas, state, horizon_y)

        # 3. Z-Sorted Diorama Props & 2D-in-3D Stickman Characters (Painter's Algorithm)
        renderables: List[Tuple[float, str, Any, Tuple[float, float, float, float]]] = []
        for prop in state.props:
            proj = state.camera.project(prop.x, prop.y, prop.z, W, H)
            if proj:
                renderables.append((proj[3], "prop", prop, proj))
        for ch in state.characters:
            proj = state.camera.project(ch.x, ch.y, ch.z, W, H)
            if proj:
                renderables.append((proj[3], "char", ch, proj))

        # Farther objects first (largest z_cam -> smallest z_cam)
        renderables.sort(key=lambda item: item[0], reverse=True)

        draw = ImageDraw.Draw(canvas, "RGBA")
        for _, kind, obj, proj in renderables:
            if kind == "prop":
                self._draw_prop(canvas, draw, obj, proj, state)
                # Refresh draw handle if artifact composited glow layers
                if obj.kind == "artifact":
                    draw = ImageDraw.Draw(canvas, "RGBA")
            else:
                self._draw_stickman(canvas, draw, obj, proj, state)

        # 4. Cinematic Vignette (final mode only)
        if self.mode == "final":
            canvas.alpha_composite(self._vignette)
        else:
            # Grey draft watermark tag
            draw = ImageDraw.Draw(canvas, "RGBA")
            gfont = self._font(self.bold_font_path, 34)
            draw.rounded_rectangle([42, 42, 340, 102], radius=14, fill=(32, 36, 44, 210))
            draw.text((191, 72), "GREY DRAFT", font=gfont, fill=(235, 240, 245, 255), anchor="mm")

        # 5. Opening Title Card & Scene Captions
        if state.title_card is not None:
            self._draw_title_card(canvas, state.title_card, state.time_sec)
        if state.caption is not None:
            beat, elapsed = state.caption
            self._draw_caption(canvas, beat, elapsed)

        return canvas.convert("RGB")


# ---------------------------------------------------------------------------
# Streaming H.264 Video Encoder (imageio-ffmpeg)
# ---------------------------------------------------------------------------


def render_video(
    scene_builder: Callable[[float, float], SceneState],
    output_mp4: Optional[str],
    duration: float = 18.0,
    fps: int = 30,
    width: int = 1080,
    height: int = 1920,
    mode: str = "final",
    sample_frames: Optional[Dict[int, str]] = None,
    crf: int = 18,
) -> Dict[str, Any]:
    """Render frames via Pillow and encode directly to H.264 MP4 via imageio-ffmpeg."""
    import imageio_ffmpeg

    renderer = DioramaRenderer(width=width, height=height, mode=mode)
    total_frames = int(round(duration * fps))
    sample_frames = sample_frames or {}

    proc = None
    if output_mp4:
        os.makedirs(os.path.dirname(os.path.abspath(output_mp4)), exist_ok=True)
        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
        cmd = [
            ffmpeg_exe,
            "-y",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-s", f"{width}x{height}",
            "-pix_fmt", "rgb24",
            "-r", str(fps),
            "-i", "-",
            "-an",
            "-vcodec", "libx264",
            "-pix_fmt", "yuv420p",
            "-preset", "medium",
            "-crf", str(crf),
            "-movflags", "+faststart",
            output_mp4,
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)

    t_start = time.perf_counter()
    if output_mp4:
        frames_to_render = range(total_frames)
    else:
        frames_to_render = sorted(sample_frames.keys())

    for idx in frames_to_render:
        t = idx / float(fps)
        state = scene_builder(t, duration)
        img = renderer.render_frame(state)
        if idx in sample_frames:
            out_png = sample_frames[idx]
            os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
            img.save(out_png, format="PNG")
        if proc and proc.stdin:
            proc.stdin.write(img.tobytes())

    stderr_text = ""
    if proc:
        assert proc.stdin is not None
        proc.stdin.close()
        stderr_bytes = proc.stderr.read() if proc.stderr else b""
        ret = proc.wait()
        stderr_text = stderr_bytes.decode("utf-8", errors="replace")
        if ret != 0:
            raise RuntimeError(f"ffmpeg failed (code {ret}):\n{stderr_text}")

    elapsed = time.perf_counter() - t_start
    mp4_size = os.path.getsize(output_mp4) if (output_mp4 and os.path.exists(output_mp4)) else 0
    return {
        "render_seconds": elapsed,
        "total_frames": len(list(frames_to_render)),
        "fps": fps,
        "duration_target": duration,
        "mp4_bytes": mp4_size,
        "output_mp4": output_mp4,
        "sample_frames": sample_frames,
    }


# ---------------------------------------------------------------------------
# Built-in Demo Story: "CAHAYA DI LEMBAH" (18s, 2 Stickmen + Glowing Crystal)
# ---------------------------------------------------------------------------

DEMO_CAPTIONS: List[CaptionBeat] = [
    CaptionBeat(2.2, 4.1, ["Sesuatu bersinar", "di tengah tanah..."], (255, 255, 255)),
    CaptionBeat(4.2, 6.0, ['"Apa benda ini?"'], (255, 217, 61)),
    CaptionBeat(6.2, 8.3, ["Ia memanggil", "temannya mendekat."], (255, 255, 255)),
    CaptionBeat(8.5, 10.4, ['"Lihat, ini bukan', 'batu biasa!"'], (255, 217, 61)),
    CaptionBeat(10.6, 12.2, ["Satu sentuhan", "pelan saja..."], (255, 255, 255)),
    CaptionBeat(12.3, 14.3, ["Tiba-tiba", "cahayanya meledak!"], (255, 217, 61)),
    CaptionBeat(14.6, 16.5, ["Benda itu bangkit", "menerangi lembah."], (255, 255, 255)),
    CaptionBeat(16.6, 17.95, ["Misteri baru dimulai."], (255, 217, 61)),
]

DEMO_CAMERA_TRACK: List[Tuple[float, Camera3D]] = [
    # Wide establishing push-in during 2s opening title
    (0.0, Camera3D(x=-0.35, y=2.35, z=-10.2, yaw=0.03, pitch=-0.12, focal=1150.0)),
    (2.2, Camera3D(x=-0.55, y=1.95, z=-8.3, yaw=0.04, pitch=-0.10, focal=1180.0)),
    # Dolly in & slight pan left following Stickman A discovering the glowing object
    (5.8, Camera3D(x=-0.65, y=1.68, z=-6.5, yaw=0.07, pitch=-0.09, focal=1220.0)),
    # Smooth orbit/pan right as Stickman B approaches from the far path
    (8.6, Camera3D(x=0.55, y=1.82, z=-7.4, yaw=-0.07, pitch=-0.10, focal=1190.0)),
    (10.5, Camera3D(x=0.10, y=1.65, z=-6.4, yaw=-0.01, pitch=-0.09, focal=1230.0)),
    # Intimate close dolly-in as Stickman A reaches out and touches the crystal
    (12.2, Camera3D(x=0.02, y=1.48, z=-5.5, yaw=0.0, pitch=-0.08, focal=1260.0)),
    (13.8, Camera3D(x=-0.10, y=1.62, z=-6.6, yaw=0.02, pitch=-0.08, focal=1210.0)),
    # Dramatic pull-back + subtle crane up for the floating crystal payoff
    (16.2, Camera3D(x=0.22, y=2.15, z=-8.8, yaw=-0.03, pitch=-0.05, focal=1160.0)),
    (18.0, Camera3D(x=0.32, y=2.32, z=-9.6, yaw=-0.04, pitch=-0.03, focal=1140.0)),
]

DEMO_STATIC_PROPS: List[PropSpec] = [
    # Distant valley trees
    PropSpec("tree", -4.8, 0.0, 11.5, size=2.1),
    PropSpec("tree", -2.9, 0.0, 13.8, size=1.8),
    PropSpec("tree", 5.2, 0.0, 10.5, size=2.2),
    PropSpec("tree", 6.8, 0.0, 14.0, size=2.4),
    PropSpec("tree", -5.6, 0.0, 5.8, size=1.85),
    PropSpec("tree", 4.6, 0.0, 5.2, size=1.75),
    # Midground diorama storytelling props
    PropSpec("signpost", -2.95, 0.0, 2.80, size=1.18, extra={"label": "ZONA 0"}),
    PropSpec("rock", 2.35, 0.0, 2.1, size=1.05),
    PropSpec("rock", -2.85, 0.0, 0.85, size=0.88),
    PropSpec("rock", 3.10, 0.0, 6.4, size=1.25),
    PropSpec("rock", -1.95, 0.0, 6.8, size=1.0),
    # Grass & flowers along the path (adds foreground & midground depth)
    PropSpec("grass", -1.85, 0.0, -1.65, size=0.85, extra={"flower": True}),
    PropSpec("grass", 1.78, 0.0, -1.45, size=0.90, extra={"flower": True}),
    PropSpec("grass", -2.25, 0.0, 1.35, size=0.72, extra={"flower": False}),
    PropSpec("grass", 2.05, 0.0, 1.45, size=0.75, extra={"flower": True}),
    PropSpec("grass", -1.45, 0.0, 4.10, size=0.78, extra={"flower": False}),
    PropSpec("grass", 2.65, 0.0, 4.30, size=0.82, extra={"flower": True}),
]


def build_demo_scene(t: float, duration: float = 18.0) -> SceneState:
    cam = eval_camera_track(DEMO_CAMERA_TRACK, t)

    # --- Glowing Artifact State ---
    art_x, art_z = 0.0, 0.25
    if t < 12.1:
        art_hover = 0.22 + 0.05 * math.sin(t * 3.2)
        art_intensity = 0.85 + 0.15 * math.sin(t * 3.8)
        shockwave = 0.0
        beam = 0.0
        ambient_boost = 0.08
    elif t < 14.3:
        k = clamp((t - 12.1) / 2.2, 0.0, 1.0)
        art_hover = 0.24 + smoothstep(k) * 0.42 + 0.03 * math.sin(t * 24.0) * (1.0 - k)
        art_intensity = 1.0 + 0.95 * smoothstep(clamp((t - 12.1) / 0.8, 0.0, 1.0))
        shockwave = clamp((t - 12.1) / 1.15, 0.0, 1.0)
        beam = smoothstep(clamp((t - 12.8) / 1.4, 0.0, 1.0)) * 0.45
        ambient_boost = 0.12 + 0.55 * smoothstep(k)
    else:
        k = smoothstep(clamp((t - 14.3) / 2.4, 0.0, 1.0))
        art_hover = 0.66 + k * 1.48 + 0.07 * math.sin(t * 3.0)
        art_intensity = 1.85 + 0.25 * math.sin(t * 4.5)
        shockwave = 0.0
        beam = 0.45 + 0.55 * k
        ambient_boost = 0.67 + 0.33 * k

    artifact = PropSpec(
        "artifact",
        art_x,
        0.0,
        art_z,
        size=0.95 + 0.18 * beam,
        extra={
            "hover_y": art_hover,
            "intensity": art_intensity,
            "shockwave": shockwave,
            "beam": beam,
        },
    )

    # --- Stickman A (Red beanie + yellow scarf explorer) ---
    if t < 1.9:
        # Just entering far left during title
        ax = lerp(-4.2, -3.25, smoothstep(t / 1.9))
        az = 0.45
        a_pose, a_expr = "walk", "neutral"
        a_phase = t * 6.5
        a_look = (0.7, 0.1)
        a_alert = ""
    elif t < 3.85:
        k = smoothstep((t - 1.9) / 1.95)
        ax = lerp(-3.25, -1.18, k)
        az = lerp(0.45, 0.30, k)
        a_pose, a_expr = "walk", "curious"
        a_phase = t * 7.2
        a_look = (0.85, 0.35)
        a_alert = ""
    elif t < 5.0:
        ax, az = -1.18, 0.30
        a_pose, a_expr = "surprised", "surprised"
        a_phase = t * 4.0
        a_look = (0.85, 0.45)
        a_alert = "!" if t < 4.7 else ""
    elif t < 6.1:
        ax, az = -1.12, 0.30
        a_pose, a_expr = "point", "speaking"
        a_phase = t * 3.0
        a_look = (0.9, 0.42)
        a_alert = "?" if t < 5.8 else ""
    elif t < 8.4:
        ax, az = -1.15, 0.30
        a_pose, a_expr = "wave", "happy"
        a_phase = t * 5.2
        a_look = (0.9, -0.15)
        a_alert = ""
    elif t < 10.6:
        ax, az = -1.08, 0.28
        a_pose, a_expr = "point", "speaking"
        a_phase = t * 3.2
        a_look = (0.85, 0.40)
        a_alert = ""
    elif t < 12.1:
        k = smoothstep((t - 10.6) / 1.5)
        ax = lerp(-1.08, -0.86, k)
        az = 0.28
        a_pose, a_expr = "reach", "curious"
        a_phase = t * 2.5
        a_look = (0.95, 0.48)
        a_alert = ""
    elif t < 14.3:
        k = smoothstep(clamp((t - 12.1) / 0.55, 0.0, 1.0))
        ax = lerp(-0.86, -1.48, k)
        az = lerp(0.28, 0.52, k)
        a_pose, a_expr = "surprised", "surprised"
        a_phase = t * 5.0
        a_look = (0.85, 0.10)
        a_alert = "!" if t < 13.4 else ""
    else:
        ax, az = -1.48, 0.52
        a_pose, a_expr = "amazed", "amazed"
        a_phase = t * 3.0
        a_look = (0.65, -0.78)
        a_alert = ""

    dist_a = math.hypot(ax - art_x, az - art_z)
    glow_a = clamp((1.65 - dist_a * 0.45) * (0.45 + 0.55 * ambient_boost), 0.12, 0.95)
    stickman_a = StickmanSpec(
        x=ax,
        y=0.0,
        z=az,
        facing=1.0,
        pose=a_pose,
        phase=a_phase,
        expression=a_expr,
        look_x=a_look[0],
        look_y=a_look[1],
        tunic_color=(224, 90, 71),
        accent_color=(246, 206, 94),
        hat="beanie",
        glasses=False,
        scarf=True,
        alert_symbol=a_alert,
        glow_strength=glow_a,
    )

    # --- Stickman B (Blue cap + round glasses friend, walks in from far Z -> near Z!) ---
    characters: List[StickmanSpec] = [stickman_a]
    if t >= 5.6:
        if t < 9.2:
            k = smoothstep((t - 5.6) / 3.6)
            bz = lerp(8.2, 0.42, k)
            # Follow the winding valley path as B approaches in perspective!
            bx = lerp(DioramaRenderer.path_center_x(bz) + 0.35, 1.16, smoothstep(k))
            b_pose = "run" if k < 0.72 else "walk"
            b_expr = "curious"
            b_phase = t * (9.5 if b_pose == "run" else 7.2)
            b_look = (-0.85, 0.20)
            b_alert = ""
        elif t < 10.6:
            bx, bz = 1.16, 0.42
            b_pose, b_expr = "inspect", "surprised"
            b_phase = t * 3.0
            b_look = (-0.90, 0.48)
            b_alert = "?" if t < 10.2 else ""
        elif t < 12.1:
            bx, bz = 1.06, 0.36
            b_pose, b_expr = "inspect", "curious"
            b_phase = t * 2.5
            b_look = (-0.92, 0.45)
            b_alert = ""
        elif t < 14.3:
            k = smoothstep(clamp((t - 12.1) / 0.55, 0.0, 1.0))
            bx = lerp(1.06, 1.56, k)
            bz = lerp(0.36, 0.58, k)
            b_pose, b_expr = "surprised", "surprised"
            b_phase = t * 5.0
            b_look = (-0.85, 0.08)
            b_alert = "!" if t < 13.4 else ""
        else:
            bx, bz = 1.56, 0.58
            b_pose, b_expr = "amazed", "amazed"
            b_phase = t * 3.0
            b_look = (-0.65, -0.78)
            b_alert = ""

        dist_b = math.hypot(bx - art_x, bz - art_z)
        glow_b = clamp((1.65 - dist_b * 0.45) * (0.45 + 0.55 * ambient_boost), 0.05, 0.95)
        stickman_b = StickmanSpec(
            x=bx,
            y=0.0,
            z=bz,
            facing=-1.0,
            pose=b_pose,
            phase=b_phase,
            expression=b_expr,
            look_x=b_look[0],
            look_y=b_look[1],
            tunic_color=(58, 134, 245),
            accent_color=(142, 236, 255),
            hat="cap",
            glasses=True,
            scarf=False,
            alert_symbol=b_alert,
            glow_strength=glow_b,
        )
        characters.append(stickman_b)

    # Active caption beat
    active_cap: Optional[Tuple[CaptionBeat, float]] = None
    for beat in DEMO_CAPTIONS:
        if beat.start <= t <= beat.end:
            active_cap = (beat, t - beat.start)
            break

    title_card = TitleCardSpec(
        badge="SEGMENT ZERO · 2D-IN-3D",
        title="CAHAYA DI LEMBAH",
        subtitle="Diorama Pseudo-3D · 1080x1920",
        duration=2.0,
    )

    return SceneState(
        camera=cam,
        mood="dusk",
        props=DEMO_STATIC_PROPS + [artifact],
        characters=characters,
        title_card=title_card,
        caption=active_cap,
        time_sec=t,
        ambient_glow_boost=ambient_boost,
    )


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Render 1080x1920 Stickman 2D-in-3D animation (Segment Zero style)."
    )
    parser.add_argument("--mode", choices=["grey", "final"], default="final")
    parser.add_argument("--duration", type=float, default=18.0)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--output", type=str, default="renders/segment-zero-uji.mp4")
    parser.add_argument("--frame-awal", type=str, default="renders/sz-frame-awal.png")
    parser.add_argument("--frame-tengah", type=str, default="renders/sz-frame-tengah.png")
    parser.add_argument("--frame-akhir", type=str, default="renders/sz-frame-akhir.png")
    parser.add_argument(
        "--frames-only",
        action="store_true",
        help="Render only the 3 checkpoint PNG frames (fast grey-draft check).",
    )
    parser.add_argument(
        "--out-dir",
        type=str,
        default="",
        help="Optional directory override for grey-draft frames-only mode.",
    )
    args = parser.parse_args()

    fps = args.fps
    if args.out_dir and args.frames_only:
        f_awal = os.path.join(args.out_dir, f"sz-{args.mode}-awal.png")
        f_tengah = os.path.join(args.out_dir, f"sz-{args.mode}-tengah.png")
        f_akhir = os.path.join(args.out_dir, f"sz-{args.mode}-akhir.png")
    else:
        f_awal = args.frame_awal
        f_tengah = args.frame_tengah
        f_akhir = args.frame_akhir

    # Checkpoint timestamps:
    # awal   = 0.8s (opening title over live valley diorama)
    # tengah = 9.6s (both stickmen met around glowing artifact + caption + parallax)
    # akhir  = 16.9s (climax levitating crystal lighting valley + amazed stickmen + caption)
    sample_frames = {
        int(round(0.8 * fps)): f_awal,
        int(round(9.6 * fps)): f_tengah,
        int(round(16.9 * fps)): f_akhir,
    }

    result = render_video(
        scene_builder=build_demo_scene,
        output_mp4=None if args.frames_only else args.output,
        duration=args.duration,
        fps=fps,
        width=1080,
        height=1920,
        mode=args.mode,
        sample_frames=sample_frames,
    )
    print(f"Mode           : {args.mode}")
    print(f"Frames rendered: {result['total_frames']}")
    print(f"Render time    : {result['render_seconds']:.2f} s")
    if result["output_mp4"]:
        mb = result["mp4_bytes"] / (1024 * 1024)
        print(f"MP4 output     : {result['output_mp4']} ({result['mp4_bytes']} bytes / {mb:.2f} MB)")
    for idx, path in sorted(sample_frames.items()):
        print(f"Sample frame   : #{idx} (t={idx/fps:.2f}s) -> {path}")


if __name__ == "__main__":
    main()
