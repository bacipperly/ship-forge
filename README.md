# Ship forge

A random spaceship generator. Every seed is a different pixel-art ship, built into a 3D hull that spins against space with a thruster plume. You can render it in seven styles: smooth, pixel, dither, cross-hatch, ASCII, linocut or riso.

## Run

```bash
python3 -m http.server 8766
```

Open http://localhost:8766/.

## Use

- **Drag** the ship to spin and tilt it. **Scroll** or pinch to zoom. **Double-click** to reset the view.
- **New ship** makes a fresh ship. **Auto new ship** swaps ships on a timer.
- The same **Seed** and **Type** always give the same ship. With Type "any", the seed alone is enough.
- Hull, accent, glass and engine colours are colour pickers.
- **Pattern** has 16 decals. **Plume** has 8 thruster styles.
- Drag any slider's **name or value** sideways to scrub it. Hold Shift for fine steps.

See `docs/pixel-render-handoff.md` for how to bring the pixel style into the game.
