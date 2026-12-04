# Ship forge

A random spaceship generator for Brett's 2D space game. Seeded, mirrored pixel-art silhouettes (fighter, bug, bomber, saucer) become chunky 3D hulls that spin against space with a thruster plume. Everything can be rendered in seven print/retro styles: smooth, pixel, dither, cross-hatch, ASCII, linocut and riso.

It was split out of the Space Effects Lab (`../Effects Explorer/space-effects-lab`, where `effects/ship-forge.html` is the original copy). The two copies are now separate; changes here don't flow back to the lab.

Public on GitHub: https://github.com/bacipperly/ship-forge. GitHub Pages serves `main` at https://bacipperly.github.io/ship-forge/, so pushing to `main` updates the live site. Commits use the GitHub noreply email, which keeps the personal address out of the public history.

Also published as a private claude.ai artifact: https://claude.ai/artifact/B3uZedXHFvy1Qk5FXFhCqw
To republish it from Claude Code, use the Artifact tool with `file_path` = `index.html` and pass `lib/explorer-hook.js` and `lib/effect.css` in `files` whenever they change.

## Run it

No build step. Serve the folder over HTTP, because WebGL pages misbehave on `file://`:

```bash
python3 -m http.server 8766
```

Then open http://localhost:8766/.

## Layout

```
index.html                  The whole generator: markup, controls, ship generator, mesh builder, and both shader passes.
lib/explorer-hook.js        Shared UI layer copied from the lab. It:
                            - turns "Name: value" cycle buttons into split controls showing every option
                            - lays out the effect full-window with a scrolling side panel of controls
                            - makes slider labels and values scrubbable (drag sideways; Shift = fine)
                            - can be paused and driven by a parent page over postMessage (harmless when standalone)
lib/effect.css              Theme variables and control styles.
docs/pixel-render-handoff.md  How to reproduce the pixel style as a full-screen pass in the game (prompt, spec, GLSL, checks).
```

## How it works

1. **Generate.** `genShip(seed, type)` builds a 15×15 mirrored grid with an rng (mulberry32) seeded from the Seed slider. It keeps only cells connected to the spine. Thickness grows with distance from the edge, plus a bump on the spine. One cell becomes the cockpit (kind 1) and the rear cells become nozzles (kind 2). `genSaucer` builds a lathe profile instead: dome rows, rim (alternate segments are portholes), underside.
   - **Seed + Type fully determine the ship.** With Type "any", the seed also picks the type.
   - **Randomize ship** rolls everything about the ship: seed, type, pattern, plume, the four colours, thickness, pattern scale and the thruster sliders. It never touches style, background, view or print controls.
   - Defaults: pixel style, spin 0%, tilt 80°, banking 30%. Double-click resets tilt to 80°.
2. **Mesh.** `buildMesh` turns each cell into a box (voxel hull), or each lathe row into an N-sided prism. Each vertex has 10 floats: position, normal, local position (used for decals) and kind.
3. **Pass 1 (FS1).** Renders the ship into an offscreen RGBA8 buffer. The channels are:
   - R = diffuse light
   - G = `(kind*3 + pattern + .5) / 16`, where pattern 0/1/2 = hull / accent / accent highlight
   - B = linear depth `(viewZ - CD + 2) / 4`
   - A = coverage

   Decals (`pat()`) are computed in local ship space, so they stick to the hull. 16 patterns. Flames are static and scaled by ship length (`SL`) from the tail (`TZ`).
4. **Pass 2 (FS2).** Full-screen styling.
   - `samp(p)` reads the buffer, works out the base colour from the colour pickers and kind, draws the background and adds the plumes.
   - Each engine is projected in JS to a screen position, a backward direction and a length (`E0..2`, `D0..2`). `plume()` draws one of 21 styles (`PM`): jet, helix, rings, sparkles, waves, needles, goo, furnace, then the wacky ones in `wacky()`: bubbles, morse, hiccup, eels, tractor beam, lightning, confetti, comic puffs, glyphs, spirograph, void, rainbow, pixel snake.
   - `plume()` returns brightness, haze halo and darkness. Darkness (`gDk`) is only used by void: it blacks out the background and the hull behind the plume.
   - Plumes can colour themselves with `tint()` (confetti, glyphs, rainbow, hiccup smoke). `samp` turns that into `gEC`, which the style branches use instead of `ENG` for plume colour.
   - Morse reads the seed through the `SD` uniform, so each ship taps out its own word.
   - A plume is hidden where the hull is in front of it, by comparing B with the engine depth.
   - Heat haze offsets the buffer and background lookups near the plume.
   - The style branches (`ST`) all use `samp`, `comp`, `emit` and `edge`.

## Conventions

- Keep it one self-contained page: one inline script, shaders in template strings.
- Controls must stay readable by the hook:
  - sliders: `<input type=range id>` with `<label for>` and a readout `<span id="<id>o">`
  - options: cycle buttons labelled `Name: value`
  - colours: `<input type=color id>` with `<label for>`
- No guess buttons: every multi-option control is a `Name: value` cycle button, and the hook shows all its values.
- Hatching and grain use screen pixels (`gl_FragCoord`, scaled by `DP`), not UVs.
- WebGL1 / GLSL ES 1.0: loops need constant bounds, and uniform arrays are avoided (engines are E0..E2 / D0..D2).

## Ideas not built yet

- A "hangar" of favourite seeds to step through.
- A fleet: several ships at once.
- Exporting a sprite sheet of rotation frames for the game.
- Night plate and halftone styles.
- Loading hand-drawn silhouettes instead of generated ones.
