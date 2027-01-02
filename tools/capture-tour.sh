#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Capture the silent PlayOS tour clip for playos.dev (Sprint 148).
#
# Runs the real PlayOS host session under headless Weston (Sprint 135/137) and
# grabs shell SIGUSR1 screenshots at ~1.7 fps for the SDK Reference
# sample, plus one boot-splash frame and one profile-picker frame, then encodes
# WebM (VP9) / MP4 (H.264) / poster into site/assets/media/.
#
# Why this shape: the host session has no controller/keyboard forwarding
# (playos-spec desktop-session.md), so interactive navigation / overlay capture
# is not scriptable here. The clip shows boot → profile picker → a launched
# game (SDK Reference) from the real session; it is silent (no audio device in
# the session).
#
# The session runs at 1920x1080 (the shell lays out its 1920x1080 logical UI; a
# 1280x720 session output crops it off-centre) and the encode scales to 1280x720.
#
# Usage: tools/capture-tour.sh [OUT_DIR]
#   OUT_DIR defaults to site/assets/media; frames stay in a temp dir only when
#   KEEP_FRAMES=1.
# Requires: weston, ffmpeg, python3 (+ Pillow), and the session payload in
#           $PLAYOS_SDK/session (default playos-tools/sdk).

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKSPACE="$(cd "$ROOT/.." && pwd)"
OUT_DIR="${1:-$ROOT/site/assets/media}"
PLAYOS_SDK="${PLAYOS_SDK:-$WORKSPACE/playos-tools/sdk}"
SAMPLE_DIR="$WORKSPACE/playos-samples/sdk-reference"
PLAYOS_BIN="$PLAYOS_SDK/bin/playos"
SESSION_BIN="$PLAYOS_SDK/session/bin"
FPS=2
GAME_SECONDS="${GAME_SECONDS:-22}"
SIZE="${SIZE:-1920x1080}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/playos-tour.XXXXXX")"
export XDG_RUNTIME_DIR="$WORK/wayland"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
export WAYLAND_DISPLAY="wayland-0"
export PLAYOS_SESSION_ROOT="${PLAYOS_SESSION_ROOT:-$HOME/.local/share/playos/session}"
SHOTS="$PLAYOS_SESSION_ROOT/data/profiles/default/screenshots"

WPID=""
cleanup() {
    set +e
    pkill -x playos-shell 2>/dev/null
    pkill -x playos-compositor 2>/dev/null
    [ -n "$WPID" ] && kill "$WPID" 2>/dev/null
    if [ "${KEEP_FRAMES:-0}" = "1" ]; then
        echo "frames kept in $WORK" >&2
    else
        rm -rf "$WORK"
    fi
}
trap cleanup EXIT

for tool in weston ffmpeg python3; do
    command -v "$tool" >/dev/null || { echo "error: $tool is required" >&2; exit 2; }
done
[ -x "$PLAYOS_BIN" ] || { echo "error: playos CLI not found at $PLAYOS_BIN (set PLAYOS_SDK)" >&2; exit 2; }
[ -d "$SAMPLE_DIR" ] || { echo "error: sample not found at $SAMPLE_DIR" >&2; exit 2; }

W="${SIZE%x*}"
H="${SIZE#*x}"
weston --backend=headless-backend.so --socket="$WAYLAND_DISPLAY" --width="$W" --height="$H" --idle-time=0 \
    >"$WORK/weston.log" 2>&1 &
WPID=$!
sleep 2

wait_for_shell() {
    local i pid
    for i in $(seq 1 240); do
        pid="$(pgrep -f "$SESSION_BIN/playos-shell" | head -1 || true)"
        if [ -n "$pid" ] && pgrep -f "$SESSION_BIN/playos-compositor" >/dev/null 2>&1 \
            && [ -S "$PLAYOS_SESSION_ROOT/run/control.sock" ]; then
            echo "$pid"
            return 0
        fi
        sleep 0.25
    done
    return 1
}

cleanup_session_procs() {
    pkill -f "$SESSION_BIN/playos-shell" 2>/dev/null || true
    pkill -f "$SESSION_BIN/playos-compositor" 2>/dev/null || true
    pkill -f "$SESSION_BIN/playos-overlay" 2>/dev/null || true
    pkill -f "$SESSION_BIN/playos-session" 2>/dev/null || true
    rm -rf "$PLAYOS_SESSION_ROOT/run"
    sleep 1
}

# Send SIGUSR1 to the shell and copy the resulting new PNG to $1.
grab_new() {
    local dest="$1" pid="$2" tries=0 f s1 s2
    find "$SHOTS" -maxdepth 1 -name 'playos-*.png' 2>/dev/null | sort >"$WORK/.known" || true
    kill -USR1 "$pid" 2>/dev/null || return 1
    while [ "$tries" -lt 60 ]; do
        while IFS= read -r f; do
            [ -n "$f" ] || continue
            if ! grep -qxF "$f" "$WORK/.known"; then
                s1="$(stat -c %s "$f" 2>/dev/null || echo 0)"
                sleep 0.12
                s2="$(stat -c %s "$f" 2>/dev/null || echo 0)"
                if [ "$s1" -gt 0 ] && [ "$s1" = "$s2" ]; then
                    cp "$f" "$dest"
                    return 0
                fi
            fi
        done < <(find "$SHOTS" -maxdepth 1 -name 'playos-*.png' 2>/dev/null | sort)
        tries=$((tries + 1))
        sleep 0.1
    done
    return 1
}

echo "== 1/4 boot splash frame"
rm -rf "$PLAYOS_SESSION_ROOT"
timeout 150 "$PLAYOS_BIN" session --screenshot "$WORK/splash.png" --size "$SIZE" \
    --screenshot-timeout 60 --json >"$WORK/session-splash.json" 2>&1 || true
[ -s "$WORK/splash.png" ] || { echo "error: boot splash capture failed" >&2; exit 1; }
cleanup_session_procs

echo "== 2/4 profile picker frame"
rm -rf "$PLAYOS_SESSION_ROOT/run"
timeout 60 "$PLAYOS_BIN" session --timeout 24 --size "$SIZE" --json >"$WORK/session-picker.json" 2>&1 &
SPID=$!
SHELL_PID="$(wait_for_shell)" || { echo "error: shell process never appeared" >&2; exit 1; }
sleep 10
grab_new "$WORK/picker.png" "$SHELL_PID" || cp "$WORK/splash.png" "$WORK/picker.png"
wait "$SPID" 2>/dev/null || true
cleanup_session_procs

echo "== 3/4 SDK Reference gameplay frames (~${GAME_SECONDS}s at ~1.7 fps)"
game_frames=0
for attempt in 1 2 3; do
    rm -f "$WORK"/game-*.png 2>/dev/null || true
    rm -rf "$PLAYOS_SESSION_ROOT/run"
    timeout 180 "$PLAYOS_BIN" session "$SAMPLE_DIR" --launch --size "$SIZE" \
        --timeout $((GAME_SECONDS + 14)) --json >"$WORK/session-game.json" 2>&1 &
    SPID=$!
    SHELL_PID="$(wait_for_shell)" || { echo "attempt $attempt: shell never appeared" >&2; cleanup_session_procs; continue; }
    sleep 9
    frames=0
    deadline=$((SECONDS + GAME_SECONDS))
    while [ "$SECONDS" -lt "$deadline" ]; do
        if ! kill -0 "$SHELL_PID" 2>/dev/null; then break; fi
        idx=$((frames + 1))
        target="$WORK/game-$(printf '%04d' "$idx").png"
        if grab_new "$target" "$SHELL_PID"; then
            frames=$idx
        fi
    done
    wait "$SPID" 2>/dev/null || true
    cleanup_session_procs
    game_frames=$frames
    if [ "$game_frames" -gt 4 ]; then break; fi
    echo "attempt $attempt captured only $game_frames gameplay frames; retrying"
done
[ "$game_frames" -gt 4 ] || { echo "error: not enough gameplay frames captured ($game_frames)" >&2; exit 1; }
MAX_GAME_FRAMES=$((FPS * 22))
if [ "$game_frames" -gt "$MAX_GAME_FRAMES" ]; then game_frames="$MAX_GAME_FRAMES"; fi
echo "captured $game_frames gameplay frames"

echo "== 4/4 assembling $FPS fps timeline + encoding"
mkdir -p "$OUT_DIR"
frames_dir="$WORK/frames"
mkdir -p "$frames_dir"
seq=0
for _ in 1 2 3; do
    seq=$((seq + 1)); cp "$WORK/splash.png" "$frames_dir/$(printf 'f-%04d.png' "$seq")"
done
for _ in 1 2 3; do
    seq=$((seq + 1)); cp "$WORK/picker.png" "$frames_dir/$(printf 'f-%04d.png' "$seq")"
done
for i in $(seq 1 "$game_frames"); do
    seq=$((seq + 1)); cp "$WORK/game-$(printf '%04d' "$i").png" "$frames_dir/$(printf 'f-%04d.png' "$seq")"
done

ffmpeg -y -loglevel error -framerate "$FPS" -i "$frames_dir/f-%04d.png" \
    -vf "scale=1280:720:flags=lanczos" -c:v libx264 -preset slow -crf 28 -pix_fmt yuv420p \
    -movflags +faststart -an "$OUT_DIR/tour.mp4"
ffmpeg -y -loglevel error -framerate "$FPS" -i "$frames_dir/f-%04d.png" \
    -vf "scale=1280:720:flags=lanczos" -c:v libvpx-vp9 -crf 36 -b:v 0 -row-mt 1 -pix_fmt yuv420p \
    -an "$OUT_DIR/tour.webm"

python3 - "$WORK/game-0001.png" "$OUT_DIR/tour-poster.webp" <<'PY'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
with Image.open(src) as im:
    im.convert("RGB").save(dst, "WEBP", quality=82, method=6)
print("poster:", dst)
PY

echo "== done"
ls -l "$OUT_DIR/tour.webm" "$OUT_DIR/tour.mp4" "$OUT_DIR/tour-poster.webp"
