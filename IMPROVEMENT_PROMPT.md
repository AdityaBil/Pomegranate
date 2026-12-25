# Anaar — Feature Expansion & Functionality Improvement Prompt

You are working inside the existing **Anaar** repository (`React 18` + `TypeScript` + `Vite` + vanilla `Three.js 0.170.0`).
**First examine the existing codebase thoroughly** — preserve its hyperrealistic studio lighting, PBR materials, procedural textures, wireframe background lattice, fisheye post-processing, `TitleReveal` liquid-cursor → CRT title with crown, `SoundEngine` procedural Web Audio foley, and clean luxury editorial aesthetic.

## Current Codebase Map & Real Issues to Fix Along the Way

- `src/three/PomegranateExperience.ts` (~2,104 lines) — main WebGL engine, input/orbit controller, state machine (`whole | sliced | bloom | empty | exploded`), scripted knife timeline (`updateKnife`), cap lift, petal springs, dual `InstancedMesh` aril simulation (`arilOuter`, `arilInner` with states `AR_IN | AR_FALL | AR_REST | AR_CRUSH | AR_HIDDEN | AR_EXPLODE | AR_CAM`), shards, particle nebula snapshot, and PostFX loop.
- `src/three/fruitGeometry.ts` — hardcoded horizontal split at `CUT_Y = 0.46`, `buildCapGeometry()`, 6 fixed `buildPetalGeometry(k)`, `buildBaseGeometry()`, `buildSeptaGeometry(k)`, `createArilGeometry()`, and `createArilLayout()`.
- `src/three/knife.ts` — detailed paring knife (`buildKnife(woodTex)`, `KNIFE_PIVOT_X = 0.74`, blade runs along `+X` with cutting edge facing `-Y`, tip at `x = 1.53`). Currently hidden except during `updateKnife()`.
- `src/three/FloorStage.ts` — wet slate floor (`FLOOR_Y = -1.02`, `SPLAT_SPAN = 15`) with persistent canvas decal puddles (`addSplat(x, z, r, hue, seed)`).
- `src/three/PostFX.ts` — `EffectComposer` + `FisheyeShader` (`uStrength = 0.085 + pulse * 0.29`, radial chromatic aberration) + `OutputPass`.
- `src/components/ScreenJuice.tsx` — Canvas2D crimson flood (`idle | flood | hold | clear`), currently auto-wipes via `HOLD_SECONDS = 9.0` calling `onAutoWipe` → `engine.resetAll()`.
- `src/components/ControlDock.tsx` — floating right-side control rail (compact bottom pill on mobile).
- `src/audio/SoundEngine.ts` — procedural Web Audio foley (`ui`, `slice`, `peel`, `snap`, `drop`, `splat`, `shake`, `explode`, `disintegrate`, `wipe`).
- `src/App.tsx` & `src/types.ts` — app shell, keyboard shortcuts (`S`, `E`, `D`, `R`, `M`), `UiState`.

### Existing Bugs / Technical Debt to Fix While Implementing
1. **Hardcoded `arilsRemaining: 0` in `emitState()` (`PomegranateExperience.ts:2056`):** Actually count remaining `AR_IN` arils so HUD stats and the newspaper report real numbers.
2. **Inverse-fisheye raycast correction:** Because `PostFX.ts` warps the rendered image with barrel distortion (`uStrength = 0.085 + pulse * 0.29`), pointer coordinates sent to `_ray.setFromCamera(...)` drift away from rendered pixels near screen edges and during pulses. Write an inverse barrel-distortion helper to unwarp pointer NDC before raycasting so **single-seed picking** and **free-motion knife cutting** feel pixel-accurate everywhere on screen.
3. **Redundant state ternary in `detonate()` (`PomegranateExperience.ts:1656`):** Clean up when extending explosion telemetry.
4. **Stop auto-wiping juice during the Newspaper + Drink Juice flow:** `ScreenJuice.tsx` currently clears and resets the fruit automatically after `HOLD_SECONDS = 9.0`. Disable/pause that auto-wipe timer during the exploded state so the user always gets to read the newspaper and drink the juice at their own pace (while keeping `Reset` / `Wipe` available anytime).
5. **Falling/released aril bowl collision (`PomegranateExperience.ts:1268–1276`):** Uses a fixed cylinder (`r < 0.82`). Update deflection checks cleanly so dropped/tossed seeds behave believably around intact base/halves and open petals.
6. **Stencil flag note (`PomegranateExperience.ts:320`):** The renderer currently sets `stencil: false`. Either keep caps geometry-based (preferred — real tumbling shadows and no stencil artifacts) or explicitly enable `stencil: true` if stencil-capped clipping planes are used.
7. **Clean modularization:** Extract the new subsystems into focused files (e.g., `src/three/SeedPicker.ts`, `src/three/FreeKnifeController.ts`, `src/three/meshSlicer.ts`, `src/components/NewspaperPopup.tsx`) instead of bloating `PomegranateExperience.ts` further.

---

## Feature 1: Interaction Modes + Single-Seed Picking & Moving

Add a crisp, tactile segmented **Mode Switcher** inside `ControlDock` (and compact mobile bar) so controls never conflict with camera orbiting:
- **Orbit** (key `1` or `O`) — existing drag-to-orbit, click-to-slice/peel/shake behavior.
- **Pick Seed** (key `2` or `P`) — grab and move any single aril freely in 3D space.
- **Free Knife** (key `3` or `K`) — wield the 3D knife in free motion to cut the fruit at any angle.
*(Bonus ergonomics: allow right-mouse drag or two-finger pinch/drag to still orbit/zoom while in Pick or Knife mode; in Orbit mode, holding `Shift` while grabbing a seed also works.)*

### Single-Seed Picking Requirements
- Raycast against `arilOuter` (`InstancedMesh` returns `hit.instanceId`) using inverse-fisheye unwarped NDC rays, plus a small nearest-screen-radius fallback tolerance on touch screens (`pointer: coarse`) so grabbing a tiny ruby seed on mobile feels effortless.
- Allow picking seeds in **any visible playable state**:
  - Exposed seeds inside the sliced/blooming fruit (`AR_IN` — gently pluck them right out with a subtle wet snap!).
  - Falling seeds mid-air (`AR_FALL` — catch one like a reflex game!).
  - Intact resting seeds sitting on the wet slate floor (`AR_REST`).
  - Sliced half seeds attached to free-cut chunks.
- Add a new `AR_GRABBED` state (e.g., `const AR_GRABBED = 7`) in `PomegranateExperience.ts` so gravity, `releaseQueue`, and mutual deflection ignore the held seed while **`arilInner` stays locked inside `arilOuter`** at identical transform.
- **Visual Feedback & Feel:**
  - Hovering a pickable seed shows a grab cursor (`grab` → `grabbing`), subtle scale lift (~`1.18x` damped), and delicate rim/emissive highlight (without affecting unhovered instances).
  - While grabbed, move the seed along a **camera-facing drag plane** anchored at its grab depth, with silky spring smoothing and subtle tilt toward pointer velocity.
  - Scroll wheel (or `Q`/`E`) while holding a seed nudges it closer/farther from the camera so users can move it freely in all 3 axes.
  - Releasing applies clamped **throw velocity** sampled from recent pointer movement:
    - Gentle drop lets it tumble straight down and bounce/crush on `FloorStage`.
    - Flinging it downward or hard across the floor **crushes/splats it on impact**, spawning crimson droplets (`droplets.spawn`), a glossy `FloorStage.addSplat(...)` puddle, and wet pop/splat Web Audio.
    - Track stats: `seedsPicked` (shown subtly in the newspaper crime report!).
- **Sound:** Add `pick()` (delicate wet pluck/plink) and `release()` (soft glassy flick) in `SoundEngine.ts`.

---

## Feature 2: Free-Motion 3D Knife Cutting

Reuse the detailed stainless paring knife from `src/three/knife.ts` (`buildKnife(woodTex)`). Keep the existing scripted **Slice** button (`S`) working smoothly for one-click slicing, AND add full **free-motion manual cutting** when in **Free Knife** mode (`K` / `3`).

### Free-Motion Knife Control
- When **Free Knife** mode activates:
  - Smoothly bring the 3D knife into view tracking the pointer on a dynamic camera-aligned work plane passing through the fruit center.
  - Apply natural spring follow and **velocity-driven wrist tilt** so the blade feels heavy, sharp, and alive in the user's hand.
  - **Blade Orientation Control:**
    - Scroll wheel (or `Q`/`E` keys, or an angled drag tilt / sleek minimal angle dial on mobile) rotates the knife's **roll/cut angle** smoothly across a full 360°, letting users cut horizontally, diagonally, vertically, or at any custom angle.
    - Support **right-drag / two-finger drag** to orbit around the fruit first, then align and cut from any side.
  - **Real-Time Cut Preview:**
    - When hovering across the fruit silhouette, project a razor-thin translucent **crimson-gold targeting line / edge glint** along the exact intersection of the knife edge and fruit surface so the user always sees where their blade will bite.
    - While pressing/dragging to swipe through the fruit, render a short **fading slash trail ribbon** following the blade edge.

### Performing the Actual Cut
- When the user presses and drags (mouse or touch) through the pomegranate along an entry → exit swipe:
  - Calculate the real 3D **cut plane** `(planePoint, planeNormal)` from the swipe vector and the camera's forward depth direction (reject tiny accidental taps < minimum swipe length, showing subtle wobble feedback).
  - Add tactile **contact resistance** (brief damped slowdown while crossing the rind), micro camera shake, brief fisheye pulse (`addPulse`), metallic-wet blade sound modulated by swipe speed (`startBladeLoop` / `scrape` / `cutComplete`), continuous crimson `droplets.spawn(...)` sparks right along the exact blade-fruit contact point, and wet juice droplets landing on `FloorStage`.
  - **True Arbitrary-Plane Fruit Slicing (`src/three/meshSlicer.ts`):**
    - Avoid fake 2D lines drawn over the fruit — **actually split the 3D mesh into separate solid pieces along the user's cut plane!**
    - Build a lightweight, reliable `BufferGeometry` triangle plane-clipper that splits triangles across an arbitrary `THREE.Plane`, linearly interpolating `position`, `normal`, `uv`, and vertex `color` (supporting material groups or clean separate rind/pith meshes).
    - **Cap the open cut cross-section** on both halves by collecting intersection boundary edges, stitching ordered polygon loops, triangulating them (e.g., ear-clipping or fan with `ShapeUtils.triangulateShape`), and assigning the creamy wet pith cross-section material (`pithDisk` / `cut` material with wet clearcoat sheen).
    - **Partition arils by signed distance** from the cut plane (`plane.distanceToPoint(arilWorldPos)`):
      - Arils within a thin slice band (`|d| < 0.08`) pop loose immediately into `AR_FALL` with outward juice spray & spin, raining down to crush on the floor!
      - Arils on Side A stay bound to Piece A; arils on Side B stay bound to Piece B (tracking each piece's transform matrix cleanly so picking seeds out of either half works!).
    - **Physical Separation:** Push the smaller/upper piece gently off the cut seam along the plane normal + slight tilt/gravity so the freshly cut jewel interior flashes open toward the camera; pieces either settle gracefully onto the wet slate floor with a bounce or can be **sliced again** (cap total active sliced chunks at e.g. 6 pieces for locked 60fps performance; gently nudge user to `Explode` or `Reset` once maxed out).
    - Track `cutsMade` for the newspaper crime report!
    - Cleanly dispose temporary sliced geometries on `Reset` (`R`) and ensure **Particle Disintegration (`D`)** and **Explode (`E`)** work seamlessly on both intact **and** free-cut pieces.

---

## Feature 3: Sudden Fun Newspaper Popup After Explode + "Now Drink Its Juice"

### Dramatic Comedic Timing & Visual Choreography
- When the user triggers **Explode** (`E` or the dock button):
  1. Run the existing anticipation squash, radial blast, rind shards, lens-flying arils, camera shake, fisheye shockwave, and `ScreenJuice` crimson flood + dripping rivulets.
  2. **Disable/pause `ScreenJuice`'s 9-second auto-wipe** so the juice stays wet on the screen until the user finishes drinking it (or explicitly presses `Reset` / `Wipe`).
  3. After a punchy comedic beat (**~1.1–1.4s** post-detonation, right as the crimson juice hits the lens and begins dripping), **suddenly slam/spin in a fun vintage-meets-editorial newspaper popup** (`src/components/NewspaperPopup.tsx`):
     - Animation: snappy tilted fly-in/scale slam (`-8°` → `-2°` slight overshoot spring bounce) accompanied by a crisp **camera flash pulse** + **newspaper slap / rustle / vintage flash-bulb stinger** in `SoundEngine.ts`. (Under `prefers-reduced-motion: reduce`, fade cleanly in place with no spin/flash.)
     - Styling: Tactile warm aged newsprint (`#efe3c8` → `#dfd0ae` subtle paper grain texture, central horizontal fold crease, crisp dark ink `#181312`, fine double-rule column borders, and **a couple of translucent crimson juice smudges/splatters clinging to a corner of the paper** so it feels part of the crime scene!).
     - Masthead: Fun satirical orchard paper — e.g. **`THE DAILY ORCHARD`** (with live date, `LATE CRIME EDITION · VOL. IV`, `PRICE: 1 ARIL`).
     - **Exact Main Headline (huge, bold condensed display serif, impossible to miss):**
       # **"A Pomegranate got killed!!"**
     - **Witty Subhead & Mini Article Blurb:** Funny crime-report tone (e.g., *"Witnesses heard a dramatic squash, followed by 560+ rubies fleeing toward the lens. Floor currently declared unmoppable. Suspect believed to be holding the knife."*).
     - **Live Crime-Scene Box / Stats:** Stylized halftone chalk-outline illustration of a pomegranate (or monochrome halftone snapshot of the canvas captured right at detonation!) plus live session telemetry:
       - `Arils spilled` (`arilsTotal` − `arilsRemaining`)
       - `Free cuts made` (`cutsMade`)
       - `Seeds picked` (`seedsPicked`)
     - **Primary Interactive CTA:** Prominent ruby-and-brass button right at the bottom of the front page: **`Drink Its Juice`** (with a sleek glass/straw icon), plus a subtle corner **`×`** (`Read & close`) button so the user can dismiss the paper first if they want to admire the dripping screen before drinking.

### Interactive "Now Drink Its Juice" Experience
Clicking **`Drink Its Juice`** (or a floating **`Drink Juice`** pill shown if the user closes the paper while juice remains on screen) launches a hilarious, super tactile **juice-draining mini-experience** inside `ScreenJuice.tsx` (or a coordinated `JuiceDrinker` overlay):
- Dismiss the newspaper neatly to the side/offscreen (crisp paper slide-out).
- Rise a sleek **antique-brass / striped glass straw** smoothly into the bottom of the viewport, dipping right into the crimson pool.
- **Interactive Sipping (effortless on desktop & mobile):**
  - **Hold pointer/mouse/spacebar** to continuously slurp down the juice, **OR click/tap repeatedly** for big comedic sips, **OR click a quick `Gulp All` / `Drink` button** for accessibility.
  - Display a playful minimal juice gauge (`100%` → `0%`, e.g., thin crimson vertical bar beside the straw or tiny HUD badge).
  - As the juice level drops:
    - The crimson flood surface **visibly drains downward from the top** with a **sloshing, tilted wavy meniscus** driven by straw horizontal sway / pointer position!
    - Rising translucent **air bubbles** pop near the top edge and inside the straw column (subtle bright crimson surge pulsing upward through a translucent straw segment!).
    - Remaining thick rivulets stretch/recede gently downward into the pool.
    - Play **procedural Web Audio straw-slurp / bubbly gurgle / gulp foley** in `SoundEngine.ts` (looping filtered resonant noise + wet bubble sine pops while actively drinking, stopping immediately on release, culminating in a playful finishing *slurp-pop!*).
- **Completion State (`0%` juice left):**
  - Retract the straw, clear the glass completely, and pop a cheeky brief stamp/toast: **`Glass empty · 100% refreshed`** (sub-caption: *"The pomegranate has been fully consumed."*) with an instant **`Reform Anaar`** button (calling `resetAll()`).
  - Keyboard shortcuts: `Space` / `Enter` to drink while in the juice-drinking phase; `Escape` closes the newspaper (leaving the juice ready to drink); `R` resets everything instantly at any point.

---

## Performance, Accessibility & Verification Checklist

Before finishing, run `npm run build` (`tsc --noEmit && vite build`) with zero errors and verify every flow visually at desktop (`1440×900`) and mobile (`390×844`):
1. **Orbit Mode (`1`/`O`)** still rotates/zooms smoothly and slices/peels on tap with no accidental triggers on drag.
2. **Pick Seed Mode (`2`/`P`)** raycasts accurately even near viewport edges (inverse fisheye verified!), highlights hovered single seed, lifts & moves it in 3D without dragging the camera, preserves its inner seed core, and flings/drops it to bounce or crush into a glossy `FloorStage` splat.
3. **Free Knife Mode (`3`/`K`)** smoothly glides the 3D `knife.ts` blade with velocity wrist-tilt and adjustable angle, previews the cut line, slices the real 3D pomegranate geometry into separate capped halves/pieces along the user's actual swipe plane, pops loose arils along the cut seam, and supports cutting again (up to the performance cap).
4. **Explode (`E`)** floods the screen with `ScreenJuice` (NO premature 9-second wipe!), slams in the tilted **`THE DAILY ORCHARD`** newspaper popup reading **`"A Pomegranate got killed!!"`** with live stats & juice smudges.
5. **`Drink Its Juice`** smoothly slides the paper away, raises the straw, lets the user hold/tap/Spacebar to slurp the sloshing crimson screen down to `0%` with bubbles and slurp Web Audio foley, and offers a crisp **`Reform Anaar`** reset.
6. **Disintegration (`D`)**, **Background Wireframe Lattice**, **Fisheye PostFX**, **TitleReveal** (`Anaar` + crown liquid-cursor CRT mask), **Reset (`R`)**, and **Mute (`M`)** all work seamlessly with zero console errors, zero memory leaks (sliced geometries properly disposed on reset), and graceful `prefers-reduced-motion: reduce` support.
