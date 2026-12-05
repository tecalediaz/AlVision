---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["src/ui/styles.css","src/render/renderer.ts"]
---

# AlVision · escenario principal (index.html)

Mode: Experience. Single-page instrument; desktop only, phones get a blocking notice.

Audience/job: general public trying a demo at a desktop camera; must draw a first string with two hands and hear it within a minute. Constraints: camera feed is the ground; controls must be reachable by an imprecise hand cursor (pinch); no yellow, blue is the primary colour; nothing reads as generic AI UI.

## Direction contract

THESIS: Minimal instrument: the live camera and the strings are the whole interface; chrome shrinks to a wordmark, a status line, one thin control bar and a hint. Refuses cards, panels, glass and decorative motion.

OWN-WORLD: Near-black ground (#08090B), darkened full-colour camera, white ink (#EEF0F3) with grey secondary (#A2A8B2), a single blue accent (#3D6BFF) for the active/primary state and sounding strings, red (#FF6B6B) only for errors and clear. Schibsted Grotesk throughout. No yellow.

STORY: The visitor reads three numbered steps, starts the camera, pinches with both hands to stretch a string, crosses it with a fingertip and hears it while the wire lights blue.

FIRST VIEWPORT: Intro: left-aligned headline "Tendé cuerdas en el aire.", blue primary button "Activar cámara y sonido" and a text link "Probar con el mouse", over the darkened camera. Stage: wordmark top-left, status top-right, live data readout (camera, detection, hands, strings, audio) on the right, centred control bar at the bottom.

FORM: user-directed replacement of the split-flap board ("mucho más simple y minimalista"). Code-led, no rasters.

FINISH: verified in the browser at 1440x900 and mobile; DESIGN.md records the system.
