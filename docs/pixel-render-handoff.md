# Pixel render pass: handoff for the game

How to reproduce the **pixel** look from the Space Effects Lab (Ship forge, Style: pixel, Pixel size 8) as a rendering stage in the game.

---

## 1. Prompt to paste into your game's AI

> Add a full-screen "pixel" post-processing pass to the game's renderer, following `docs/pixel-render-handoff.md` exactly (spec in section 2, reference shader in section 3, checks in section 5).
>
> In short: render the world into an offscreen target, then draw it to the screen in flat 8×8 CSS-pixel blocks (8 × devicePixelRatio device pixels). Each block is sampled once, at its centre. Lit surfaces get exactly three brightness steps (×0.42 / ×0.70 / ×1.0). Every object gets a 1-block outline in #08080F, plus a fainter inner crease line where lighting jumps. Thruster and explosion glow is drawn as at most three hard colour bands. Use NEAREST filtering everywhere, with no anti-aliasing and no smoothing. Snap the camera to whole blocks so the grid doesn't crawl.
>
> Keep the UI and text outside the pass. Make the block size a single setting (default 8), and add an on/off switch so the pass can be compared against the normal rendering.
>
> Before changing anything, tell me how this engine lets us render the scene into an offscreen texture and run a full-screen fragment shader over it (for Phaser 4: a camera filter, or a RenderTexture drawn through a Shader game object). Then implement it and show me a zoomed screenshot that passes the checks in section 5.

If the game is a separate repo, copy this file into it (or paste the whole file below the prompt).

---

## 2. The look, precisely

| Thing | Value |
|---|---|
| Block size | **8 CSS px** = `8 * devicePixelRatio` device px. One flat colour per block. |
| Sampling | Each block is sampled **once, at its centre**: `blockCentre = (floor(p / b) + 0.5) * b`. |
| Shading on lit surfaces | 3 steps from the light value: `light < 0.30 → base × 0.42`, `light < 0.62 → base × 0.70`, else `base × 1.0`. |
| Glass / cockpit (emissive-ish) | `base × (0.5 + 0.5 × step)`, so it never gets darker than half. |
| Engine nozzle | `mix(base × step, engineColour, 0.4)` |
| Outline | **1 block thick**, colour `#08080F` (0.03, 0.03, 0.06), wherever coverage differs between this block and any of the 4 neighbour blocks (±1 block). |
| Inner crease line | Inside an object, where `light` differs by more than 0.3 from a neighbour block: the same colour at 70% strength. |
| Emission (plume, explosions) | Intensity `I` (0–1.7). `I > 0.95 → #FFFAEB`; `I > 0.5 → mix(engine, white, 0.3)`; `I > 0.15 → mix(scene, engine × 0.8, 0.85)`; below 0.15 → nothing. Hard bands, no gradient. |
| Background stars | Evaluated at the block centre too, so each star is one solid square block. |
| Filtering | NEAREST everywhere. No MSAA, no bilinear sampling, no mipmaps on the render targets. |
| Grid anchoring | The grid is fixed to the screen. Snap the camera's scroll to multiples of the block size, or the world will appear to crawl through the grid. |

### What the pass needs from the scene

The lab renders the ship first into an offscreen buffer that keeps **separate** channels:

- **coverage** (alpha): is there an object here?
- **light** (0–1): diffuse lighting only, without colour
- **base colour**: the colour the surface is painted (hull, decal or glass)
- **emission intensity**: thruster plume or glow

Keeping light separate from colour is what gives clean three-step shading. A dark red hull and a white hull both get the same three steps.

If the game only has finished sprite colours, use the **fallback** in the shader: posterise each colour channel to 4 levels. It is close, but not identical.

### Cheaper equivalent

Sampling block centres from a full-resolution image gives the same result as rendering the scene **at 1/8 resolution** (`ceil(W/8) × ceil(H/8)`, NEAREST) and scaling it up. With the low-resolution target, "±1 block" in the outline test becomes "±1 texel". It is much cheaper, so prefer it on phones.

---

## 3. Reference shader (GLSL ES 1.0, works in WebGL1/2 and Phaser)

```glsl
precision highp float;
uniform sampler2D uScene;   // rgb = base colour, a = coverage (0 = empty)
uniform sampler2D uLight;   // r = diffuse light 0..1 (optional, see uHasLight)
uniform sampler2D uGlow;    // r = emission intensity 0..1.7 (optional), e.g. thruster plumes
uniform vec2  uRes;         // render size in device pixels
uniform float uBlock;       // 8.0 * devicePixelRatio
uniform float uHasLight;    // 1.0 if uLight is provided, else 0.0 (fallback posterise)
uniform vec3  uEngine;      // engine / glow colour
uniform vec3  uSpace;       // colour of empty space, e.g. vec3(0.012, 0.016, 0.04)

vec4  S(vec2 p) { return texture2D(uScene, clamp(p / uRes, 0.0, 1.0)); }
float Lt(vec2 p){ return texture2D(uLight, clamp(p / uRes, 0.0, 1.0)).r; }

// 1 = draw outline here. Silhouette edges at full strength, lighting creases at 70%.
float edge(vec2 p, float d) {
  vec4 c = S(p), a = S(p + vec2(d, 0.)), b = S(p - vec2(d, 0.)),
       e = S(p + vec2(0., d)), f = S(p - vec2(0., d));
  float m = max(max(abs(c.a - a.a), abs(c.a - b.a)), max(abs(c.a - e.a), abs(c.a - f.a)));
  m = step(0.5, m);                                   // coverage is treated as on/off
  float crease = 0.0;
  if (uHasLight > 0.5) {
    float l0 = Lt(p);
    float dl = max(max(abs(l0 - Lt(p + vec2(d, 0.))), abs(l0 - Lt(p - vec2(d, 0.)))),
                   max(abs(l0 - Lt(p + vec2(0., d))), abs(l0 - Lt(p - vec2(0., d)))));
    crease = step(0.5, c.a * a.a * b.a * e.a * f.a) * step(0.3, dl);
  }
  return max(m, crease * 0.7);
}

void main() {
  float b  = uBlock;
  vec2  pb = (floor(gl_FragCoord.xy / b) + 0.5) * b;   // centre of this block
  vec4  s  = S(pb);
  vec3  col;

  if (s.a > 0.5) {
    if (uHasLight > 0.5) {
      float l  = Lt(pb);
      float lv = l < 0.30 ? 0.42 : l < 0.62 ? 0.70 : 1.0;
      col = s.rgb * lv;
    } else {
      col = floor(s.rgb * 4.0 + 0.5) / 4.0;            // fallback: posterise to 4 levels
    }
  } else {
    col = uSpace;                                      // (draw stars into uScene, or add them here per block)
  }

  float I = texture2D(uGlow, clamp(pb / uRes, 0.0, 1.0)).r;
  if (I > 0.15) col = I > 0.95 ? vec3(1.0, 0.98, 0.92)
                    : I > 0.5  ? mix(uEngine, vec3(1.0), 0.3)
                    :            mix(col, uEngine * 0.8, 0.85);

  col = mix(col, vec3(0.03, 0.03, 0.06), edge(pb, b));
  gl_FragColor = vec4(col, 1.0);
}
```

Notes:

- `gl_FragCoord` has y pointing up. Keep every texture lookup in the same pixel space as above (`p / uRes`) and the blocks line up.
- In Phaser 4 shaders, the fragment source starts with `#pragma phaserTemplate(shaderName)` and reads `varying vec2 outTexCoord` (y up). Phaser passes no time or resolution uniforms automatically, so set `uRes` and `uBlock` yourself in `setupUniforms`. (These notes come from the Space Effects Lab's Phaser builds.)
- Sprites with soft edges (alpha 0.3–0.7) are treated as on or off at 0.5, which keeps outlines one block thick.

---

## 4. Where this lives in the lab (for reading the original)

- `index.html` uses two WebGL passes:
  - **Pass 1** (`FS1`) renders the 3D ship into an offscreen buffer:
    - R = light
    - G = surface kind and decal id (`(kind*3 + pattern + .5) / 16`; kind 0 = hull, 1 = glass, 2 = nozzle)
    - B = linear depth
    - A = coverage
  - **Pass 2** (`FS2`) applies the style. The pixel style is the `ST < 1.5` branch: `samp(pb)` samples the scene at the block centre, then come the three-step shading, the plume bands and `edge(pb, b)`.
  - Thruster plumes are drawn in screen space from each engine's projected position and direction (`plume()`), and hidden behind the hull using the depth in B.
- Open `index.html` and set **Style: pixel** and **Pixel / cell size: 8** to see the reference look.

---

## 5. Checks (have the AI show you these)

1. **Zoomed screenshot.** Every 8×8 block is one flat colour, and the block edges line up with the screen grid.
2. **Shading.** A lit object shows exactly three brightness steps of its colour. There are no gradients.
3. **Outlines.** They are one block thick, always `#08080F`, never anti-aliased. Inner creases are slightly lighter.
4. **Thrusters.** At most three colour bands: white-hot core, pale engine colour, tinted edge.
5. **Camera movement.** Pan slowly: the grid stays still and the world moves in whole blocks, without crawling or shimmering.
6. **HiDPI.** On a Retina screen, blocks are still 8 CSS px, not 8 device px.
7. **On/off switch.** With the pass off, the game looks exactly as it did before.
