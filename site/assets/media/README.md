# Tour media (Sprint 148)

Committed media for the landing-page video tour:

- `tour.webm` — VP9, 1280×720, 21 s, silent (~234 KB)
- `tour.mp4` — H.264, 1280×720, 21 s, silent (~467 KB)
- `tour-poster.webp` — first gameplay frame poster (~46 KB)
- `tour-captions.vtt` — WebVTT descriptions (used by the `<track kind="captions">`)
- `tour-transcript.txt` — plain-text transcript and capture notes

## How it was produced

Captured from the real PlayOS host session (Sprint 135/137) under headless Weston with
`tools/capture-tour.sh`, which runs the session at the shell's 1920×1080 logical resolution
(nested output configured to ≥1920×1080 so the shell is not cropped), uses the shell `SIGUSR1`
screencopy path at ~1.7 fps, then downscales to 1280×720 and encodes at 2 fps with `ffmpeg`:

```sh
# prerequisites: weston, ffmpeg, python3 + Pillow, session payload in $PLAYOS_SDK/session
tools/capture-tour.sh            # writes tour.webm / tour.mp4 / tour-poster.webp here
```

Segments: boot splash (1.5 s) → profile picker (1.5 s) → SDK Reference sample (~18 s).

## Capture limits (why the clip is boot → picker → game)

The host session has no controller/keyboard forwarding (`playos-spec/src/desktop-session.md`),
`/dev/uinput` is root-only on the capture host and `/dev/input` is not readable by the build
user, so interactive navigation, game launch by hand and the in-game overlay cannot be
scripted on the host. `/dev/input` also has no gamepad, so the SDK Reference readout shows
`controller: none` and the launcher uses the pre-created session profile. The clip is silent
because the session has no audio device. Everything shown is real captured output; no
frames were rendered, retouched or synthesized.
