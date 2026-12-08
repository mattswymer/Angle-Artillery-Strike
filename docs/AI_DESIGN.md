# Combat AI Design

## Purpose

Build a credible opponent for Player vs CPU without changing the established weapon set, combat rules, or physics. Difficulty should come primarily from strategic priorities, information quality, and decision consistency—not hidden knowledge or perfect aim.

The AI must use the same movement, aiming, firing, cooldown, hazard, and turn-resolution rules as a human player.

## Current repository audit

### Existing foundations

- `src/main.js` owns the live match, active character, turn transitions, projectile firing, terrain, hazards, camera, and UI.
- `src/sim/active-character.js` exposes the same walk/jump behavior used by human movement.
- `src/sim/combatant.js` exposes character health, active/ragdoll state, recovery, and physics bodies.
- `src/sim/combat-rules.js` centralizes hit damage, match outcomes, damage records, and elimination records.
- `src/sim/environmental-hazards.js` manages barrels, mines, and fire and now exposes detached read-only hazard snapshots.
- `src/terrain.js` provides the occupancy mask, solid-cell queries, surface lookup, terrain materials, and terrain carving.
- `src/sim/weapons.js` describes special behavior, cooldown state, and weapon-specific parameters.
- `src/sim/roster.js` defines character roles and archetypes.
- `src/sim/team-turn-order.js` advances the living combatants through alternating team turns.
- The draft has a simple CPU picker that balances archetypes. This is draft logic only.
- The `gameMode === "cpu"` path automates the Red team's draft picks and runs a live combat controller for Red turns. It evaluates normal attacks, safe movement, and Fortify, Shockwave, Torch's Flamethrower, and Viper's Sniper at the selected Easy, Medium, or Hard difficulty; the remaining character specials are still deferred.

### Missing capabilities

The information model, shot predictor, attack evaluator, knock-off and splash estimators, protection evaluator, movement evaluator, unified action selector, seeded aim error, and the first four special evaluators now exist. The live CPU turn controller executes normal attacks, Fortify, Shockwave, or useful movement through the normal game action paths. Remaining gaps include evaluators for the other character specials, more extensive scenario coverage, decision traces, and seeded match tuning.

### Integration constraints

- Keep `src/main.js` as the owner of the real game state and action execution.
- Do not let the AI read live opponent coordinates directly during planning.
- Provide the AI a deliberately restricted snapshot: its own team, terrain, hazards, game settings, and enemy tracks supplied by the information model.
- The tactical planner should be pure or close to pure: it evaluates a snapshot and returns a proposed action. It should not mutate Planck bodies or the live match.
- The live game adapter executes the selected action through the same movement and firing functions used by a human. The first CPU turn integration now uses the existing `fire("normal")` path and the existing walk controls; it does not create projectiles, damage, movement physics, or turn transitions independently.
- Add a read-only hazard snapshot API. The hazard manager now exposes detached barrel, mine, and fire records without Planck bodies or owner references.
- Build the planner input through an explicit allowlist snapshot. The planner receives copied actor/allies, terrain occupancy/material arrays, hazard records, settings, and last-known enemy tracks only.
- Keep the first implementation browser-native JavaScript and consistent with the existing CommonJS/browser-global module pattern.

## Ballistic prediction foundation

The first tactical-planning primitive is `src/sim/ai-trajectory.js`. It predicts ordinary ballistic projectiles using the game's reference speed (`sqrt(worldWidth * gravity)` at 100 power), gravity, and fixed-step timing. It checks the copied terrain occupancy mask along each projectile segment, accounts for projectile radius, and treats the left/right/bottom boundaries as lethal while leaving the upper world open. It also provides closest-approach and uncertainty-weighted hit-probability helpers. The predictor is pure: it reads the snapshot and returns a path/result without changing terrain or physics state.

This is a prediction primitive, not a finished aiming AI. It does not yet model character hitboxes, ragdoll poses, explosive splash, special weapons, knockback, or terrain changes during flight. Those must be layered on deliberately and tested against the live game's behavior.

## Initial direct-shot evaluator

The first evaluator lives in `src/sim/ai-attack-planner.js`. It searches a bounded set of angles and power levels, runs the pure trajectory predictor, and scores the best approach to each enemy's last-known torso area. Hit probability is reduced by both positional uncertainty and track confidence. A candidate is discarded when a known teammate would be hit before the target. The caller supplies either the actor's current muzzle origin or precomputed angle-specific muzzle origins from the actor's firing pose; the planner does not reach into live character or enemy objects.

A knock-off estimate now starts with the direct-hit radial impulse used by `resolveBlast`: the vector from the projectile impact point to the target's tracked body position, the live direct-hit delta-V and minimum falloff, plus the vertical bias. The planner then scores only the horizontal impulse component that points toward a nearby left/right lethal boundary. A target being near an edge is no longer enough by itself; a near-vertical hit or an impulse toward safety receives no edge bonus. Easy ignores the bonus, Medium gives it modest weight, and Hard gives it substantial weight. This remains an opportunity estimate rather than a ragdoll/terrain simulation, so terrain support, joints, and actual post-impact motion still need scenario validation.

This is intentionally narrow. It currently evaluates normal direct shots only. It does not yet score knock-offs, splash/indirect damage, special weapons, protection, hazards, movement, or difficulty priorities. Those should be added as separate scoring terms with their own scenario tests rather than folded into an opaque score.

## Core decision model

The AI has three cooperating layers.

### 1. Information model — what the AI believes

Maintains one track per opposing character:

- Last observed position and observation turn.
- Estimated movement direction and distance, when known.
- Confidence and uncertainty radius.
- Whether the target is currently observable.
- Last known health/state only when legitimately observed by the model.

The planner receives only these tracks—not live enemy objects or their true coordinates.

The baseline observation policy is:

- At match start, each opponent receives an initial position observation.
- After that, a track is refreshed when at least one living AI teammate has an unobstructed line of sight to that opponent.
- The same observation rules apply at every difficulty. Difficulty changes estimate precision and information error, not access to hidden state.
- If no teammate can see the opponent, the track remains at its last observed position and uncertainty grows.
- Enemy actions, hidden physics contacts, damage callbacks, and engine events do not reveal an exact position unless the observation gate independently confirms that the opponent is visible.

The observation gate may inspect live positions internally to determine visibility, but it must return only a refreshed track. The tactical planner never receives the opponent object or true coordinates through that path.

When an enemy moves without being observed, uncertainty expands based on elapsed turns, plausible movement distance, and terrain/visibility. A fresh observation contracts uncertainty again. A stationary enemy should remain easier to estimate than one that has moved repeatedly.

The information model must not infer exact enemy positions from hidden physics contacts, collision callbacks, health changes, or other engine state that a human player could not reasonably know.

### 2. Tactical planner — what would be a good move

Evaluates possible attacks, movement destinations, and defensive choices using the information tracks. It knows the terrain and hazard layout, but not hidden enemy positions.

It should return ranked candidate actions with an explanation of their estimated benefit and risk. It should not execute actions.

### 3. Decision and execution layer — what the AI actually chooses

Applies the difficulty profile, controlled imperfections, and a small amount of bounded variation to the ranked candidates. It then passes one selected action to the live game adapter.

The AI should not recalculate its decision every animation frame. It chooses once per turn, commits to that action, and lets the game resolve it.

## Tactical facets

The evaluator considers five primary facets. Survival, friendly-fire risk, and hazard safety are cross-cutting constraints that affect every facet.

### Knock-offs

Estimate whether an attack can push an enemy beyond a lethal left, right, or bottom boundary. Consider:

- Estimated target position and uncertainty.
- Direction and magnitude of knockback.
- Distance and direction to the nearest lethal boundary.
- Terrain support and likely fall path.
- Whether the shot also damages or endangers teammates.

A plausible elimination should often outweigh ordinary damage, especially at Hard difficulty. Do not award a knockout score merely because a target is near an edge; estimate whether the attack can actually produce the fall.

### Direct damage

Estimate direct-hit probability and expected damage by hit region. Account for:

- Weapon behavior, cooldown, range, and projectile speed.
- Gravity, wind, terrain obstruction, and launch clearance.
- Target-position uncertainty.
- Whether the target is active, ragdolled, protected, or likely to move before impact.
- Friendly fire and self-damage.

A low-probability long shot should not automatically outrank a reliable useful shot.

### Indirect damage

Estimate splash damage, terrain carving, explosive chain reactions, and damage caused by hazards or falling terrain. Evaluate the likely result rather than treating every terrain impact as valuable.

For early implementation, support only effects that can be predicted reliably. Complex multi-step terrain collapse and chain-reaction forecasts can be added after the basic evaluator is validated.

### Movement

Movement is a full turn cost, not a free adjustment. The initial movement evaluator samples short and medium destinations on both sides, follows the terrain occupancy mask, and rejects unsupported paths, excessive steps/slopes, ally obstruction, lethal-edge clearance violations, and routes that enter mine, fire, or barrel danger. A character already inside a hazard may move monotonically away from it, but cannot finish inside its danger radius. It compares protection, hazard relief, edge risk, and a coarse clear-firing-lane estimate against the current position, then subtracts a turn cost and travel penalty. It returns a proposed move only when the estimated benefit clears a minimum threshold; it does not execute movement. The evaluator uses the same active-character movement limits and remains separate from live physics.

Valid reasons include:

- Escaping immediate danger.
- Avoiding a mine or leaving fire.
- Reaching meaningful cover.
- Creating a materially better firing angle or range.
- Moving away from a credible knock-off threat.
- Reaching a location that creates a strong future attack opportunity.

Do not move simply because the current shot is imperfect. If a useful attack already exists, prefer attacking unless movement provides a clear strategic advantage.

### Protection

Evaluate actual protection, not just proximity to terrain. Consider line-of-sight obstruction, cover thickness/material, exposed approach angles, nearby hazards, proximity to lethal edges, and whether the position creates a trap. An initial position evaluator now samples terrain between each enemy track and a candidate position, estimates cover from the thickness of intervening terrain, and penalizes incoming exposure, armed mine/fire/barrel danger, and proximity to lethal side boundaries. It is a reusable position scorer for comparing the current position with future movement candidates; it does not move characters or select a defensive action yet.

Protection is always relevant, but its relative priority changes by difficulty.

## Difficulty profiles

Difficulty changes priorities and error budgets, not the rules of the game.

| Facet | Easy | Medium | Hard |
|---|---|---|---|
| Protection | First priority | Important | Important, but may accept calculated risk |
| Direct damage | High priority | First priority | Very high priority |
| Knock-offs | Usually overlooked | Actively considered | First priority |
| Indirect damage | Rarely selected | Situational | Actively evaluated |
| Movement | Mostly defensive | Used for better angles and position | More deliberate setup and escape |
| Information | Coarse, stale estimates | Moderate precision | More precise, still imperfect |
| Aim and execution | Larger error range | Moderate error range | Smaller error range, never zero |

The priorities are relative preferences, not rigid rules. A clearly available lethal opportunity can override a normal priority order at any difficulty. All difficulties must avoid obviously suicidal actions and respect the same hazard rules.

Personality is separate from difficulty and is deferred. The first release should have one coherent baseline style so that difficulty can be tuned independently.

## Unified action selection

The first decision selector now lives in `src/sim/ai-decision.js`. It compares the best available attack candidates with the movement proposal using difficulty-specific weights. Easy gives protective movement more influence and adds urgency when the current position has high hazard, edge, or incoming-exposure risk. Medium generally favors reliable attacks but can select meaningful movement. Hard gives attacks greater weight while retaining movement as an option when it has clear strategic value. The selector returns a ranked decision trace and a single proposed action; it does not execute that action or alter the snapshot.

Choice imperfection is applied once at selection time. A seeded generator may choose a lower-ranked candidate only when it falls inside a bounded reasonable-choice window. The same seed and inputs produce the same choice. Callers may supply already evaluated attacks and movement for testing, or pass attack-planning options to evaluate attacks from the restricted snapshot. This is a decision layer, not yet the live turn controller; the caller must still supply a valid muzzle pose and execute the chosen action through the normal game controls.

## Controlled imperfection

Avoid a flat random-miss percentage. Imperfection should arise from several independent, bounded sources:

1. **Aim error:** Implemented first pass: once per attack, a seeded offset perturbs angle and power. Easy uses the largest error range, Medium a smaller range, and Hard a narrow but nonzero range. Values are clamped to valid power and wrapped angle bounds.
2. **Information error:** The planner aims at an uncertain enemy track rather than a guaranteed live position.
3. **Choice error:** The decision layer sometimes selects a lower-ranked but still reasonable candidate.
4. **Evaluation error:** The AI occasionally misjudges the value of a complicated terrain or hazard interaction.
5. **Consistency limits:** Even Hard makes occasional imperfect choices and never has zero aim error or perfect information.

Apply variation once when the action is selected, not continuously while aiming. Use a reproducible per-turn random seed so a poor decision can be replayed and debugged. Keep the error ranges narrow enough that the AI still feels competent.

## Candidate action generation

### Attacks

Generate a bounded set of angle/power candidates for the normal attack and any available special. Use a non-mutating trajectory predictor that follows the game's projectile launch speed, gravity, wind, terrain collision, and relevant weapon parameters.

The predictor should use the same constants and behavior definitions as the live simulation. Avoid a second set of weapon damage/range values. If exact prediction is too expensive, use a coarse pass to shortlist shots followed by a more precise evaluation of the best candidates.

Score each candidate for expected knock-off value, direct damage, indirect damage, collateral risk, and self-risk. The initial indirect evaluator handles terrain-impact splash for the standard explosive attack: it applies the live splash-damage falloff, discounts uncertain/stale enemy tracks, values multiple enemies caught in one blast, and subtracts expected friendly-fire damage. It discounts splash when a direct hit is likely to stop the projectile before the predicted terrain impact. Difficulty weights are Easy 0.35, Medium 0.85, Hard 1.0. This first pass does not yet predict chain reactions, terrain collapse, or weapon-specific special effects.

### Movement

Generate a small set of meaningful destinations to the left and right, including short and moderate distances. Validate the path and destination against terrain support, slopes, other characters, mines, fire, and lethal boundaries.

Score destinations by danger reduction, cover improvement, future firing opportunities, distance from useful targets, and the attack opportunity being surrendered.

A destination in fire or beyond a mine's trigger area is invalid when a safer viable alternative exists. The planner must consider the path, not just the final point.

### Special abilities

Use the existing weapon behavior identifiers and cooldown state. The special evaluator supports Fortify (healing value based on missing health), Shockwave (radial impulse and edge-directed knock-off estimates, with a friendly knock-off penalty), and Flamethrower (cone/range evaluation against observed enemy tracks, terrain line-of-sight checks, inner/outer damage estimates, and friendly-fire penalties), and Sniper (straight-line targeting against observed tracks, terrain obstruction, uncertainty-weighted hit estimates, and teammate-crossing penalties). It uses the existing `fire("special")` path and does not alter either ability. Other character specials still need dedicated evaluators rather than being treated as stronger ordinary projectiles.

## Cross-cutting safety and risk

- Never intentionally end a move in a fire patch when a safe alternative exists.
- Treat mine trigger radius as a danger zone; path planning must not walk through it.
- Account for explosive barrels and chain reactions, including risk to the acting character and teammates.
- Penalize friendly fire and self-damage.
- Avoid ending close to lethal edges without a clear tactical benefit.
- Do not assume terrain cover is permanent; consider material and likely blast exposure.
- If no candidate action has positive strategic value, prefer a low-risk defensive action over a pointless attack or pointless movement.

## Turn execution

The AI should have a small turn state machine. The first live controller now implements this sequence for the Red team in CPU mode:

1. Wait until the character is active in the turn order and able to act.
2. Refresh enemy tracks through the information model's line-of-sight observation gate.
3. Build the restricted observation/planning snapshot.
4. Generate normal-attack candidates from the character's current muzzle pose and evaluate safe movement when the character can walk.
5. Select one action using the selected difficulty profile and seeded choice variation.
6. Execute normal fire or a timed walk through the existing human action path.
7. Let the existing projectile, damage, ragdoll, hazard, and turn-transition systems resolve the result.

This is deliberately an incremental integration: CPU turns evaluate Fortify, Shockwave, Torch's Flamethrower, and Viper's Sniper in addition to normal attacks and movement, but the other character specials are not yet modeled. Detailed decision traces are not exposed in the UI. Seeded difficulty-dependent aim error is applied once to normal attacks when executed. A CPU character with no useful candidate safely ends its turn. Browser gameplay testing is still required.

Do not let AI actions bypass cooldowns, action limits, movement constraints, physics, or turn transitions. Keep a short visible thinking/aiming delay so the AI turn is readable, but do not stall the match for lengthy calculations.

## Development logging

Provide optional structured decision traces, disabled during normal play. A trace should record:

- Difficulty and acting character.
- Enemy track confidence/uncertainty, not hidden true positions.
- Candidate actions and their score components.
- Rejected actions and the reason for rejection.
- Selected action and applied aim/decision variation.

Example:

> Selected direct attack: estimated hit probability 0.68, expected damage 31, low self-risk. Rejected movement: no meaningful improvement in cover or firing angle.

Never log hidden enemy coordinates as if they were known to the AI.

## Implementation sequence

1. **Read-only game adapter and hazard snapshot.** Implemented: the live-state adapter copies the acting character, allies, terrain, hazards, and supplied enemy tracks into an immutable allowlisted snapshot. The hazard manager exposes detached barrel, mine, and fire records. Tests verify that physics bodies and live enemy coordinates do not reach the planner.
2. **Enemy information model.** Initial implementation added: start-of-match observations, terrain-based line-of-sight checks, last-known tracks, deterministic difficulty-dependent observation error, and increasing uncertainty/confidence decay while unobserved. Tests cover visibility, stale tracks, refresh, difficulty precision, and elimination cleanup.
3. **Information model refinement and live integration.** Connect the model to the live match lifecycle and test stationary, moving, hidden, and newly observed targets.
4. **Tactical evaluator.** Initial direct-shot candidate search is implemented: ballistic candidates are scored against last-known enemy tracks using uncertainty and confidence, and shots crossing a teammate first are rejected. A radial-impulse knock-off estimate, terrain-impact splash evaluator, and reusable protection-position evaluator are implemented; splash considers multiple enemies, friendly-fire cost, track uncertainty, and difficulty weighting. Protection estimates terrain cover, incoming exposure, hazard proximity, and side-edge danger. A first movement evaluator now samples destinations, validates the full route against terrain support, step/slope limits, allies, hazards, and edge clearance, and compares protection and firing-lane improvements against the cost of surrendering an attack. It is still a proposal generator, not a live movement controller. Remaining work: validate knock-off, splash, and protection estimates against controlled live scenarios, validate movement scoring in seeded terrain, add chain reactions, and weapon-specific special-effect reasoning.
5. **Difficulty and imperfection.** Initial difficulty-weighted attack-versus-movement selection and reproducible bounded choice variation are implemented. Remaining: aim error, information refinement, and evaluation-error calibration.
6. **AI turn integration.** First live slice implemented for Red CPU turns: refresh observed tracks, evaluate normal attacks, Fortify, Shockwave, and safe movement, select by difficulty, and execute through shared fire/walk/turn paths. Remaining: evaluators for the other character specials, detailed traces, and extensive seeded match testing. Initial seeded angle/power error is implemented across all three difficulty profiles.
7. **Scenario and match testing.** Validate decisions in controlled situations before running seeded full matches. Tune difficulty based on behavior, not just win rate.

## Test plan

Unit and scenario tests should cover:

- Enemy tracks never expose live positions to the planner.
- Uncertainty increases after unobserved movement and decreases after a valid observation.
- Easy, Medium, and Hard produce distinct tactical priorities.
- A credible lethal knock-off is valued above ordinary damage at Hard.
- Easy prefers protection when exposed and threatened.
- A reliable direct hit beats a low-probability speculative shot when priorities are otherwise comparable.
- Movement is rejected when it does not improve safety, cover, or attack opportunity.
- Movement avoids mine trigger zones and fire paths/destinations.
- Friendly-fire and self-damage risk reduce candidate scores.
- Terrain obstruction and projectile physics are reflected in shot evaluation.
- Special cooldowns are respected.
- The same seed produces the same decision trace.
- AI execution consumes exactly one action and uses the normal turn-resolution path.

After unit/scenario tests, run seeded matches at each difficulty and review decision traces. Hard should be noticeably more tactically aware than Medium, but it must still miss, misjudge, and occasionally choose a merely good action over the best one.

## Deferred

- Multiple AI personalities.
- Learning from previous matches.
- Online multiplayer or remote inference.
- Sophisticated long-horizon search across multiple future turns.
- Perfect simulation of every possible terrain collapse and chain reaction.
- Difficulty-specific cheats or access to hidden live enemy state.

## Initial design guardrails

- Freeze weapon and mechanic scope during the first AI milestone.
- Do not implement all tactical facets simultaneously.
- Do not add arbitrary randomness to compensate for weak evaluation.
- Do not expose live enemy positions to the tactical planner.
- Do not let AI use actions or information unavailable to a human under the same rules.


### Multi-projectile special evaluation

The special planner evaluates the three multi-projectile attacks without changing their live weapon behavior:

- **Machine Gun:** searches straight firing lanes over the weapon's 24-unit range, estimates the five-round damage against the nearest observed target, and rejects a lane when a teammate crosses it.
- **Scatter Shot:** simulates all five ballistic rounds with their actual angular and power offsets, checks terrain impact and teammate interception, and compares center-power choices.
- **Shotgun:** evaluates the 25 straight pellets across the 40-degree cone and five-unit range, caps expected damage per target at the live 50-damage limit, and penalizes teammate exposure.

All three use last-known enemy tracks, confidence, and uncertainty. Their estimates do not read live enemy positions or modify weapon balance.


### Homing Shot evaluation

Homing Shot planning estimates the ballistic ascent to the apex, selects the nearest observed enemy track at acquisition, then simulates the live 85-degree-per-second steering limit. The guided path still collides with terrain, and teammate interception is penalized. The evaluator does not inspect live enemy positions; stale-track confidence and uncertainty reduce its expected damage.


### Cluster evaluation

Cluster planning predicts the initial impact, then samples the five bomblets' fan, speed, and lift variation. Each sample follows a bounded bounce-and-detonate simulation using the live three-bounce limit, character/hazard contact, and 4.2-second lifetime. The resulting 2.7-unit blasts are scored against observed tracks and current allies, with uncertainty discounting and capped expected damage. This is a deterministic estimate of a randomized weapon, not a change to its live randomness or physics.


### Special-attack aim imperfection

CPU attacks with a selected aim angle now receive the same deterministic, difficulty-scaled aim error as normal shots. This includes angle-only specials such as Sniper, Machine Gun, Shotgun, and Flamethrower; power is perturbed only when the selected action actually has a power value. Non-aimed actions such as Fortify and Shockwave remain unchanged.


### Grenade and Bunker Buster evaluation

Grenade planning uses its live square-root range adjustment and 5.2-unit blast radius. Bunker Buster uses a separate penetration-aware trajectory that clears a 3.38-unit tunnel after its first terrain contact, matching the live three-unit penetration plus exit offset, then predicts the next impact. Both score direct and splash damage, friendly exposure, and edge-directed blast impulse using the shared blast estimator.


### Saw and Ricochet evaluation

Saw planning evaluates its fixed-speed, terrain-cutting straight path without treating soil as an obstruction, but rejects shots where a teammate intercepts the line. Ricochet planning simulates the fixed 65% launch speed, one terrain reflection using the local surface normal, and 82% retained speed before scoring the first observed target hit. Both use uncertainty-weighted direct damage and edge-directed impulse scoring.


### Mine, Blastwave, and Disintegration Ray

Mine planning evaluates where the projectile places a persistent mine, predicts enemy movement from the last observed movement vector, and scores the 1.05-unit trigger area against the 2.25-unit blast while accounting for the owner arming distance and friendly exposure. Blastwave planning scores only its actual knockback potential and subtracts teammate edge risk; it does not invent damage. Disintegration Ray is treated as a setup action: it receives value only when its 40-degree, nine-unit cone can remove terrain blocking a tracked enemy's firing lane.


### Angle-specific projectile origins

The live CPU adapter now supplies the active character's actual muzzle position for every integer aim angle. Projectile-based special evaluators use those same pose-specific origins rather than assuming a fixed point above the actor. Immediate abilities that originate from the character body remain unchanged.
