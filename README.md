# Angle Artillery Strike

A mobile-first, landscape 2D artillery tactics game built around physics-driven combat, destructible terrain, procedural battlefields, and tactical AI.

## Project status

**Playable physics prototype; full game systems remain in development.** The current branch has a shared articulated character rig, motor-driven movement and jumping, destructible terrain, projectile physics, hit regions, health/damage, and knockback. The roster/draft, AI, scoring, and complete match loop remain in development.

## Design and development notes

- [Game Design Brief](docs/GAME_DESIGN.md)
- [Technical Plan](docs/TECHNICAL_PLAN.md)

## Running the physics prototype

1. Open `index.html` in a modern browser.
2. Keep an internet connection available so the pinned Planck.js physics library can load from jsDelivr.
3. Use the **arrow keys** to move and **Space** to jump. Use the **mouse wheel** or **+ / -** to zoom; **middle-mouse drag** or **W/A/S/D** to pan. On touch screens, use two fingers to drag/pan and pinch to zoom. Adjust angle and power, then fire. The prototype enforces one action per turn; use **End turn** to switch combatants.

The current prototype uses eight combatants, randomized starting positions and turn order, destructible dirt and rock terrain, chain-reactive explosive barrels, direct head/chest/leg hit regions, health bars, floating damage numbers, and distance-falloff blast damage. Direct hits deal 50 to the head, 40 to the body, and 30 to the legs; splash damage falls from 29 to 1 across the blast radius. These are provisional prototype values.

Active combatants now use a single fixed-rotation physics body with a box torso and rounded lower collider. Walking and jumping are direct velocity controls; a ground ray handles support and bounded step-up snapping, while the renderer draws the arms and legs with inverse kinematics. A hit replaces that active collider with the existing twelve-body articulated ragdoll, transferring its position and momentum. Recovery returns to one active body, with a six-second timeout that relocates a stuck combatant to a standable location. The old articulated gait remains only as a ragdoll recovery controller, not as the normal movement system.

The battlefield is 3.5 times the original width, with a deeper lower boundary, procedurally varied hills, valleys, mountain ridges, and three broad irregular cave systems. Terrain now uses textured soil, exposed rock, and a grassy surface edge. The camera frames the active combatant near the left or right fifth of the screen, follows shots, and supports manual pan/zoom. Explosions have separate fireball, shockwave, smoke, and debris effects. The headless test suite covers active-body stability, slopes, jumping, step-up behavior, ragdoll handoff, terrain collision, cave carving, and seeded impact/recovery cycles. The roster/draft, AI, scoring, weapon variety, and complete match loop remain in development. Mobile landscape uses a compact fixed game surface; pullback aiming hides precision sliders until requested, and New game remains available in the HUD.

## License

MIT. See [LICENSE](LICENSE).
