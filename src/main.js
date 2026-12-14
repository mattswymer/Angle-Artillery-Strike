(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const statusEl = document.getElementById("status");
  const activeNameEl = document.getElementById("active-name");
  const seedLabel = document.getElementById("seed-label");
  const angleInput = document.getElementById("angle");
  const powerInput = document.getElementById("power");
  const angleValue = document.getElementById("angle-value");
  const powerValue = document.getElementById("power-value");
  const fireButton = document.getElementById("fire");
  const specialButton = document.getElementById("special");
  const endTurnButton = document.getElementById("end-turn");
  const hazardsButton = document.getElementById("hazards-toggle");
  const aiDifficultyInput = document.getElementById("ai-difficulty");
  const angleDial = document.getElementById("angle-dial");
  const angleDialScale = document.getElementById("angle-dial-scale");
  const ANGLE_DIAL_CENTER = 150;
  const ANGLE_DIAL_PIXELS_PER_DEGREE = 3.2;
  const ANGLE_DIAL_TENSION = 0.5;
  const ANGLE_DIAL_DAMPING = 0.5;
  const ANGLE_DIAL_FLICK_BOOST = 0.25;
  let angleDialBuilt = false;
  let angleDialPointer = null;
  let angleDialPointerStartX = 0;
  let angleDialPointerStartAngle = 0;
  let angleDialLastX = 0;
  let angleDialLastTime = 0;
  let angleDialCurrent = 0;
  let angleDialTarget = 0;
  let angleDialVelocity = 0;
  let angleDialLastFrame = 0;
  let angleDialAnimating = false;

  if (!window.planck) {
    statusEl.textContent = "Physics library failed to load";
    statusEl.style.color = "#ff9b8f";
    return;
  }

  const P = window.planck;
  const V = P.Vec2;
  const CharacterRig = window.CharacterRig.create(P);
  const ActiveCharacter = window.ActiveCharacter;
  const Combatant = window.Combatant;
  const CombatRules = window.CombatRules;
  const TeamTurnOrder = window.TeamTurnOrder;
  const Draft = window.Draft;
  const CharacterRoster = window.CharacterRoster;
  const WeaponSystem = window.WeaponSystem;
  const EnvironmentalHazards = window.EnvironmentalHazards;
  const AiInformation = window.AiInformation;
  const AiAdapter = window.AiAdapter;
  const AiAttackPlanner = window.AiAttackPlanner;
  const AiTargetSolver = window.AiTargetSolver;
  const AiTrajectory = window.AiTrajectory;
  const AiAimController = window.AiAimController || globalThis.AiAimController;
  const AiMovement = window.AiMovement;
  const AiDecision = window.AiDecision;
  const AiSpecialPlanner = window.AiSpecialPlanner;
  const WORLD_WIDTH = 84;
  const WORLD_HEIGHT = 13.5;
  const TERRAIN_DEPTH = 7.5;
  const TERRAIN_SAMPLES = 421;
  const FIXED_STEP = 1 / 50;
  const GRAVITY = 10;
  const POWER_100_SPEED = Math.sqrt(WORLD_WIDTH * GRAVITY);
  const COLORS = ["#287bd1", "#d64d4d"];
  let world;
  let terrainBody;
  let terrainSystem;
  let hazards;
  let hazardsEnabled = true;
  let terrainHeights = [];
  let characters = [];
  let draftedTeams = null;
  let draft = null;
  let draftFirstTeam = null;
  let blueTeamSize = 4;
  let redTeamSize = 4;
  let gameMode = "cpu";
  let damagePopups = [];
  let activeFlames = [];
  let explosionEffects = [];
  let activeSpecialEffects = [];
  let projectileLaunchPoint = null;
  let projectileCameraTracking = true;
  let clusterBombs = [];
  let scatterPellets = [];
  let scatterVolleyStyle = null;
  let turnSettleHoldDuration = 1000;
  let scatterCameraPoints = [];
  let sawLastTerrainRebuild = 0;
  let sawTerrainDirty = false;
  let shotgunDamageByTarget = new Map();
  let shotgunPelletHits = new Map();
  let shotgunKnockbackApplied = new Set();
  let shotgunDirection = { x: 1, y: 0 };
  let machineGunCameraTarget = null;
  let machineGunCameraMode = null;
  let activeIndex = 0;
  let turnNumber = 0;
  let turnOrder = null;
  let gameOver = false;
  let matchResult = null;
  let selectedAttackType = "normal";
  let pullbackPointer = null;
  let pullbackOrigin = null;
  let pullbackDistance = 0;
  let projectile = null;
  let projectileOwner = null;
  let projectileAttackType = null;
  let projectileAttackBehavior = null;
  let projectileVelocity = null;
  let projectileBouncesRemaining = 0;
  let projectilePenetrationRemaining = 0;
  let projectileDistanceTravelled = 0;
  let projectileHomingActivated = false;
  let projectileHomingTarget = null;
  let projectileBurstQueue = [];
  let projectileBurstAngle = 0;
  let projectileBurstOwner = null;
  let projectileBurstBehavior = null;
  let projectileBurstStart = null;
  let projectilePrevious = null;
  let impactPoint = null;
  let projectileHit = null;
  let pendingImpact = false;
  let pendingMineBlast = null;
  let seed = 1;
  let held = { left: false, right: false, jump: false };
  let tapMoveDirection = 0;
  let tapMoveRemaining = 0;
  let activeAction = null;
  let pendingTurnChange = false;
  let turnTransitionElapsed = 0;
  let turnSettleCharacters = null;
  let shotRagdollFocus = [];
  let blockedTurnTime = 0;
  let activeCanActLastFrame = false;
  let aiInformation = null;
  let aiRecentMisses = [];
  const aiAimController = AiAimController.create();
  let aiPendingShotLearning = null;
  let aiDifficulty = "medium";
  let aiScheduledCharacter = null;
  let aiThinkingUntil = 0;
  let aiMovementAutoEnd = false;
  let aiMoveProgressElapsed = 0;
  let aiMoveLastX = 0;
  let aiMoveStartX = 0;
  let aiMoveNoProgress = 0;
  let aiExecutingAction = false;
  let jumpQueued = false;
  let jumpBufferTime = 0;
  let coyoteTime = 0;
  let lastFrame = 0;
  let accumulator = 0;
  let cameraX = WORLD_WIDTH / 2;
  let cameraY = 3;
  let cameraZoom = 1;
  let cameraTargetX = WORLD_WIDTH / 2;
  let cameraTargetY = 3;
  let cameraTargetZoom = 1;
  let cameraTransitionPhase = null;
  let cameraTransitionStarted = 0;
  let cameraTransitionDuration = 2350;
  let cameraTransitionFrom = null;
  let cameraTransitionOverview = null;
  let cameraTransitionTarget = null;
  let shotCameraStarted = 0;
  let shotCameraStartZoom = 1;
  let shotCameraOverviewZoom = 0.62;
  let shotCameraLaunchY = 0;
  let shotCameraApexY = 0;
  let shotPredictedImpact = null;
  let cameraHoldUntil = 0;
  let turnCameraHoldUntil = 0;
  let clusterCameraActive = false, clusterCameraHoldUntil = 0;
  let turnSettleHoldStarted = false;
  let machineGunDamageByTarget = new Map(), machineGunDirection = { x: 1, y: 0 };
  let pendingHazardBlasts = [];
  let cameraPanPointer = null;
  let cameraPanLast = null;
  let panKeys = { left: false, right: false, up: false, down: false };
  let cameraUserControlled = false;
  const cameraPointers = new Map();
  let touchGesture = null;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let pixelRatio = 1;

  function mulberry32(value) {
    return function () {
      let t = value += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function randomSeed() {
    return Math.floor(Math.random() * 0x7fffffff) || 1;
  }

  function heightAt(x, referenceY = null) {
    if (terrainSystem) return terrainSystem.surfaceAt(x, referenceY);
    const position = Math.max(0, Math.min(TERRAIN_SAMPLES - 1, x / WORLD_WIDTH * (TERRAIN_SAMPLES - 1)));
    const left = Math.floor(position);
    const right = Math.min(TERRAIN_SAMPLES - 1, left + 1);
    const blend = position - left;
    return terrainHeights[left] * (1 - blend) + terrainHeights[right] * blend;
  }

  function terrainAngleAt(x) {
    return Math.atan2(heightAt(x + 0.01) - heightAt(x - 0.01), 0.02);
  }

  function rigSettingsForX(x) {
    const angle = terrainAngleAt(x);
    const slope = Math.abs(angle) * 180 / Math.PI;
    if (slope > 25) {
      return {
        stanceHalfWidth: 0.1, pelvisRatio: 0.95,
        bendMode: angle < 0 ? "same-positive" : "same-negative",
        highSideBend: 1, lowSideBend: 1,
        stepReach: 0.34, stepLookahead: 0.36,
        hipHeightBlend: 0.8, swingHeight: 0.08,
        swingDuration: 0.2, upperBodyTorqueScale: 0.1
      };
    }
    if (slope > 1.5) {
      return {
        stanceHalfWidth: 0.1, pelvisRatio: 0.85,
        bendMode: "slope-adaptive",
        highSideBend: 0.4, lowSideBend: 1,
        stepReach: 0.12, stepLookahead: 0.41,
        hipHeightBlend: 1, swingHeight: 0.12,
        swingDuration: 0.2, upperBodyTorqueScale: 1
      };
    }
    return {
      stanceHalfWidth: 0.12, pelvisRatio: 0.95,
      bendMode: "side", highSideBend: 0.4, lowSideBend: 1,
      stepReach: 0.12, stepLookahead: 0.25,
      hipHeightBlend: 1, swingHeight: 0.12,
      swingDuration: 0.2, upperBodyTorqueScale: 1
    };
  }

  function generateTerrain(random) {
    terrainHeights = window.LandscapeGenerator.generate(
      random, TERRAIN_SAMPLES, 1.8, 12.8
    );
  }
  function rebuildTerrain() {
    terrainSystem.rebuildPhysics();
    terrainBody = terrainSystem.body;
  }

  function shuffle(values, random) {
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function randomTeamPositions(random, minX, maxX, count) {
    const positions = [];
    const hasGroundSupport = x => [-0.32, 0, 0.32].every(offset => {
      const sampleX = Math.max(0, Math.min(WORLD_WIDTH - 0.01, x + offset));
      const column = Math.floor(sampleX / terrainSystem.cellSize);
      const surfaceRow = Math.floor(
        (terrainSystem.surfaceAt(sampleX) - terrainSystem.originY) / terrainSystem.cellSize
      );
      // The rendered profile is smoothed across several mask columns. Check
      // a small vertical neighborhood rather than demanding one exact voxel.
      for (let row = surfaceRow - 7; row <= surfaceRow + 3; row++) {
        if (terrainSystem.isSolid(column, row)) return true;
      }
      return false;
    });
    const safeSlope = x =>
      Math.abs(terrainAngleAt(x)) <= 15 * Math.PI / 180 && hasGroundSupport(x);
    let attempts = 0;
    while (positions.length < count && attempts++ < 700) {
      const candidate = minX + random() * (maxX - minX);
      if (safeSlope(candidate) && positions.every(x => Math.abs(x - candidate) >= 1.35)) {
        positions.push(candidate);
      }
    }
    if (positions.length < count) {
      // Larger teams cannot always find eight gentle-slope spawn points on a
      // single half of a randomly generated map. Expand the candidate pool
      // and relax slope/spacing gradually rather than silently spawning a
      // smaller team than the draft selected.
      const supportedCandidates = Array.from({ length: 401 }, (_, index) =>
        minX + (index + 0.5) / 401 * (maxX - minX)
      ).filter(hasGroundSupport);
      for (const maxSlopeDegrees of [25, 40, 60, 90]) {
        if (positions.length >= count) break;
        const slopeLimit = maxSlopeDegrees * Math.PI / 180;
        const candidates = shuffle(
          supportedCandidates.filter(x => Math.abs(terrainAngleAt(x)) <= slopeLimit),
          random
        );
        for (const minimumSpacing of [1.25, 1.05, 0.85, 0.65]) {
          for (const candidate of candidates) {
            if (positions.length >= count) break;
            if (positions.every(x => Math.abs(x - candidate) >= minimumSpacing)) {
              positions.push(candidate);
            }
          }
          if (positions.length >= count) break;
        }
      }
      // Last-resort placement still uses the supported surface. This keeps
      // the selected roster size intact even on unusually rugged seeds.
      if (positions.length < count && supportedCandidates.length) {
        const targets = Array.from({ length: count * 4 }, (_, index) =>
          minX + (index + 0.5) / (count * 4) * (maxX - minX)
        );
        for (const target of targets) {
          if (positions.length >= count) break;
          const candidate = supportedCandidates
            .slice()
            .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))
            .find(x => positions.every(existing => Math.abs(existing - x) >= 0.45));
          if (candidate !== undefined) positions.push(candidate);
        }
      }
      if (positions.length < count) {
        // Surface-profile fallback guarantees that a valid 8v8 draft does
        // not silently become 4v4 because a particular seed has few
        // supported sample columns.
        const spacing = (maxX - minX) / (count + 1);
        for (let index = 0; index < count && positions.length < count; index++) {
          const target = minX + spacing * (index + 1);
          const candidate = Array.from({ length: 401 }, (_, sample) =>
            minX + (sample + 0.5) / 401 * (maxX - minX)
          ).sort((a, b) => Math.abs(a - target) - Math.abs(b - target))
            .find(x => positions.every(existing => Math.abs(existing - x) >= 0.45));
          if (candidate !== undefined) positions.push(candidate);
        }
      }
    }
    return shuffle(positions.slice(0, count), random);
  }

  function makeCharacter(team, number, x, definition = null) {
    const collisionGroup = -((team * 4) + number);
    const actor = Combatant.create(P, world, CharacterRig, {
      ActiveCharacter, x, heightAt, terrainAngleAt,
      settingsForX: rigSettingsForX,
      collisionGroup, team, number, worldWidth: WORLD_WIDTH,
      isOccupied: (candidateX, self) => characters.some(other =>
        other !== self && !other.eliminated &&
        Math.abs(other.body.getPosition().x - candidateX) < 0.48)
    });
    Object.assign(actor, {
      color: COLORS[team], eliminated: false,
      health: 100, maxHealth: 100,
      damageDealt: 0, eliminations: 0,
      characterId: definition?.id || `test-${team}-${number}`,
      displayName: definition?.name || `${team === 0 ? "Blue" : "Red"} ${number}`,
      archetype: definition?.archetype || "generalist",
      role: definition?.role || "Test combatant",
      aimAngle: team === 0 ? 0 : 180, aimPower: 100
    });
    actor.weaponState = WeaponSystem.createState(actor.characterId);
    return actor;
  }

  function updateCharacterRigs() {
    for (const character of characters) {
      if (character.eliminated) continue;
      const direction = character === activeCharacter()
        ? ((held.right ? 1 : 0) - (held.left ? 1 : 0) ||
          (tapMoveRemaining > 0 ? tapMoveDirection : 0))
        : null;
      character.update(FIXED_STEP, direction);
    }
  }

  function updateRigStability() {
    for (const character of characters) {
      if (character.eliminated) continue;
      if (character.mode === "active") {
        const velocity = character.body.getLinearVelocity();
        if (character.active.grounded() && Math.abs(velocity.x) < 0.35 &&
            Math.abs(velocity.y) < 0.35) character.stableTime += FIXED_STEP;
        else character.stableTime = 0;
        character.grounded = character.active.grounded();
      } else {
        character.grounded = character.rig.legs.some(leg => CharacterRig.isGroundContact(leg.foot));
      }
    }
  }

  // Posture is not a turn requirement: a knocked-down combatant can
  // still aim and fire. Only locomotion requires a recovered, stable rig.
  function canAct(character) {
    return Boolean(!gameOver && !pendingTurnChange && character && !character.eliminated && !character.gettingUp);
  }

  function canMove(character) {
    return Boolean(canAct(character) && !projectile &&
      character.mode === "active" && !character.gettingUp &&
      (activeAction === "move" || character.stableTime >= 0.08));
  }

  function createWorld(teams = draftedTeams, firstTeam = 0) {
    turnNumber = 0;
    world = new P.World({ gravity: V(0, -GRAVITY) });
    world.setAllowSleeping(true);
    world.on("begin-contact", contact => {
      const bodyA = contact.getFixtureA().getBody();
      const bodyB = contact.getFixtureB().getBody();
      const a = bodyA.getUserData();
      const b = bodyB.getUserData();
      if ((a?.kind === "projectile" || b?.kind === "projectile") &&
          projectileAttackBehavior !== "terrain-saw") pendingImpact = true;
      if (a?.kind === "cluster-bomb") {
        bodyA.setGravityScale(0.78);
        if (b?.kind === "character" || b?.kind === "hazard") {
          const bomb = clusterBombs.find(item => item.body === bodyA);
          if (bomb) bomb.detonate = true;
        }
      }
      if (b?.kind === "cluster-bomb") {
        bodyB.setGravityScale(0.78);
        if (a?.kind === "character" || a?.kind === "hazard") {
          const bomb = clusterBombs.find(item => item.body === bodyB);
          if (bomb) bomb.detonate = true;
        }
      }
    });
    const random = mulberry32(seed);
    generateTerrain(random);
    const terrainSeed = terrainHeights.noiseSeed || seed;
    const terrainMask = window.LandscapeGenerator.generateMask({
      columns: Math.ceil(WORLD_WIDTH / 0.05),
      rows: Math.ceil((WORLD_HEIGHT + TERRAIN_DEPTH) / 0.05),
      cellSize: 0.05, originY: -TERRAIN_DEPTH,
      surfaceHeights: terrainHeights, width: WORLD_WIDTH,
      seed: terrainSeed, style: "open"
    });
    terrainSystem = new window.TerrainSystem(P, world, WORLD_WIDTH, WORLD_HEIGHT + TERRAIN_DEPTH, 0.05, -TERRAIN_DEPTH, terrainHeights, terrainMask);
    // A small number of connected chambers/tunnels adds unmistakable cavern pockets
    // without turning the entire Open landscape into a cave map.
    terrainSystem.carveCaveSystem(random, 3);
    rebuildTerrain();

    const blueDefinitions = teams?.[0] || Array.from({ length: blueTeamSize }, (_, index) => ({ id: `blue-${index + 1}`, name: `Blue ${index + 1}` }));
    const redDefinitions = teams?.[1] || Array.from({ length: redTeamSize }, (_, index) => ({ id: `red-${index + 1}`, name: `Red ${index + 1}` }));
    const bluePositions = randomTeamPositions(random, 1.5, WORLD_WIDTH * 0.47, blueDefinitions.length);
    const redPositions = randomTeamPositions(random, WORLD_WIDTH * 0.53, WORLD_WIDTH - 1.5, redDefinitions.length);
    const blueTeam = bluePositions.map((x, index) => makeCharacter(0, index + 1, x, blueDefinitions[index]));
    const redTeam = redPositions.map((x, index) => makeCharacter(1, index + 1, x, redDefinitions[index]));
    const firstOrder = shuffle(firstTeam === 0 ? blueTeam : redTeam, random);
    const secondOrder = shuffle(firstTeam === 0 ? redTeam : blueTeam, random);
    characters = firstOrder.map((character, index) => [character, secondOrder[index]]).flat();
    const teamRosters = firstTeam === 0
      ? [firstOrder, secondOrder]
      : [secondOrder, firstOrder];
    turnOrder = TeamTurnOrder.create(teamRosters, firstTeam);
    hazards = EnvironmentalHazards.create(P, world);
    if (hazardsEnabled) {
    const barrelPositions = EnvironmentalHazards.selectSpawnPositions(
      random, x => terrainSystem.surfaceAt(x), characters, WORLD_WIDTH, 3,
      x => [-0.18, 0, 0.18].every(offset => {
        const sampleX = Math.max(0, Math.min(WORLD_WIDTH, x + offset));
        const column = Math.floor(sampleX / terrainSystem.cellSize);
        const surfaceRow = Math.floor(
          (terrainSystem.surfaceAt(sampleX) - terrainSystem.originY) / terrainSystem.cellSize
        );
        for (let row = surfaceRow - 7; row <= surfaceRow + 3; row++) {
          if (terrainSystem.isSolid(column, row)) return true;
        }
        return false;
      })
    );
    for (const position of barrelPositions) hazards.add(position.x, position.y);
    const minePositions = EnvironmentalHazards.selectSpawnPositions(
      random, x => terrainSystem.surfaceAt(x), characters, WORLD_WIDTH, 4,
      x => [-0.18, 0, 0.18].every(offset => {
        const sampleX = Math.max(0, Math.min(WORLD_WIDTH, x + offset));
        const column = Math.floor(sampleX / terrainSystem.cellSize);
        const surfaceRow = Math.floor(
          (terrainSystem.surfaceAt(sampleX) - terrainSystem.originY) / terrainSystem.cellSize
        );
        for (let row = surfaceRow - 7; row <= surfaceRow + 3; row++) {
          if (terrainSystem.isSolid(column, row)) return true;
        }
        return false;
      }), barrelPositions
    );
    for (const position of minePositions) {
      hazards.addMine(position.x, terrainSystem.surfaceAt(position.x) + EnvironmentalHazards.MINE_RADIUS * 0.45);
    }
    const firePositions = EnvironmentalHazards.selectSpawnPositions(
      random, x => terrainSystem.surfaceAt(x), characters, WORLD_WIDTH, 3,
      x => [-0.18, 0, 0.18].every(offset => {
        const sampleX = Math.max(0, Math.min(WORLD_WIDTH, x + offset));
        const column = Math.floor(sampleX / terrainSystem.cellSize);
        const surfaceRow = Math.floor(
          (terrainSystem.surfaceAt(sampleX) - terrainSystem.originY) / terrainSystem.cellSize
        );
        for (let row = surfaceRow - 7; row <= surfaceRow + 3; row++) {
          if (terrainSystem.isSolid(column, row)) return true;
        }
        return false;
      }), [...barrelPositions, ...minePositions]
    );
    // Guarantee one fire patch near the opening camera target. The other
    // patches remain distributed across the battlefield.
    if (firePositions.length) {
      const openingCharacter = characters[0];
      const openingX = openingCharacter.body.getPosition().x;
      const direction = openingX < WORLD_WIDTH / 2 ? 1 : -1;
      const visibleFireX = Math.max(1.25, Math.min(WORLD_WIDTH - 1.25, openingX + direction * 3.1));
      firePositions[0] = { x: visibleFireX, y: terrainSystem.surfaceAt(visibleFireX) };
    }
    for (const position of firePositions) {
      hazards.addFire(position.x, terrainSystem.surfaceAt(position.x));
    }
    }
    // Settle the simple active colliders before the first frame is rendered.
    for (let step = 0; step < 20; step++) {
      characters.forEach(character => character.active.update(FIXED_STEP, 0));
      world.step(FIXED_STEP, 8, 3);
      updateRigStability();
    }
    // Start every combatant from a stationary, actionable footing. A residual
    // spawn-settling slide must never consume a turn as if the player moved.
    for (const character of characters) {
      character.body.setLinearVelocity(V(0, 0));
      character.body.setAngularVelocity(0);
      character.active.update(FIXED_STEP, 0);
      character.body.setLinearVelocity(V(0, 0));
      character.stableTime = Math.max(character.stableTime || 0, 0.12);
    }
    aiInformation = gameMode === "cpu" && typeof AiInformation?.create === "function"
      ? AiInformation.create({ seed }) : null;
    aiRecentMisses = [];
    aiAimController.clear();
    aiPendingShotLearning = null;
    if (aiInformation) {
      const initialOpponents = characters.filter(character => character.team === 0 && !character.eliminated)
        .map(character => {
          const position = character.body.getPosition();
          return { id: `${character.team}-${character.number}`, team: character.team, x: position.x, y: position.y, alive: true };
        });
      aiInformation.initialize(initialOpponents, turnNumber, aiDifficulty);
    }
    aiScheduledCharacter = null;
    aiThinkingUntil = 0;
    aiMovementAutoEnd = false;
    aiExecutingAction = false;
    damagePopups = [];
    activeFlames = [];
    explosionEffects = [];
    activeSpecialEffects = [];
    cameraHoldUntil = 0;
    turnCameraHoldUntil = 0;
    clusterCameraActive = false; clusterCameraHoldUntil = 0;
    turnSettleHoldStarted = false;
    machineGunDamageByTarget.clear(); pendingHazardBlasts = [];
    activeIndex = characters.indexOf(turnOrder.start());
    gameOver = false;
    matchResult = null;
    activeAction = null;
    pendingTurnChange = false;
    turnTransitionElapsed = 0;
    turnSettleCharacters = null;
    shotRagdollFocus = [];
    blockedTurnTime = 0;
    activeCanActLastFrame = false;
    projectile = null;
    scatterPellets = [];
    scatterCameraPoints = [];
    machineGunCameraTarget = null;
    machineGunCameraMode = null;
    clusterBombs = [];
    projectileLaunchPoint = null;
    projectileCameraTracking = true;
    projectileOwner = null;
    projectileAttackType = null;
    projectileAttackBehavior = null;
    projectileVelocity = null;
    projectileBouncesRemaining = 0;
    projectilePenetrationRemaining = 0;
    projectileHomingActivated = false;
    projectileHomingTarget = null;
    projectileBurstQueue = [];
    projectileBurstOwner = null;
    projectileBurstBehavior = null;
    projectileBurstStart = null;
    projectilePrevious = null;
    shotPredictedImpact = null;
    impactPoint = null;
    projectileHit = null;
    pendingImpact = false;
    pendingMineBlast = null;
    cameraX = WORLD_WIDTH / 2;
    cameraY = 3;
    cameraZoom = 1;
    frameActiveCharacter(false);
    restoreActiveAim();
    updateHud();
    statusEl.textContent = "Physics running";
    statusEl.style.color = "#9fb0ba";
  }

  function activeCharacter() {
    return characters[activeIndex];
  }

  function aiObservationRecord(character) {
    const position = character.body.getPosition();
    return {
      id: String(character.team) + "-" + String(character.number),
      team: character.team,
      x: position.x,
      y: position.y,
      alive: !character.eliminated,
      eliminated: character.eliminated
    };
  }

  function executeCpuTurn(character) {
    if (gameMode !== "cpu" || character !== activeCharacter() ||
        character.team !== 1 || !canAct(character) || projectile ||
        pendingTurnChange || activeAction) return;

    try {
      const opponents = characters.filter(item =>
        item.team === 0 && !item.eliminated && item.health > 0
      );
      const shooterPosition = character.body.getPosition();
      const shooter = {
        id: String(character.team) + "-" + String(character.number),
        x: shooterPosition.x,
        y: shooterPosition.y
      };
      const aimPlans = new Map();
      const enemyTracks = opponents.map(item => {
        const position = item.body.getPosition();
        const track = {
          id: String(item.team) + "-" + String(item.number),
          team: item.team,
          lastKnown: { x: position.x, y: position.y },
          lastObservedTurn: turnNumber,
          confidence: 1,
          uncertaintyRadius: 0,
          movement: { x: 0, y: 0 },
          currentlyObservable: true
        };
        const aimPlan = aiAimController.getAimPoint({
          shooter,
          target: { id: track.id, x: position.x, y: position.y },
          difficulty: aiDifficulty,
          seed: String(seed) + ":" + String(turnNumber),
          terrain: terrainSystem,
          worldWidth: WORLD_WIDTH
        });
        aimPlans.set(track.id, aimPlan);
        return {
          ...track,
          // Solve against the opponent's real current position. Accuracy
          // error is applied by selecting among viable ballistic solutions,
          // never by moving the target to an invented coordinate.
          lastKnown: { x: position.x, y: position.y }
        };
      });

      const snapshot = AiAdapter.createSnapshot({
        actor: character,
        allies: characters.filter(item =>
          item.team === 1 && item !== character && !item.eliminated
        ),
        terrain: terrainSystem,
        hazards,
        enemyTracks,
        settings: {
          difficulty: aiDifficulty,
          hazardsEnabled: true,
          worldWidth: WORLD_WIDTH,
          worldHeight: WORLD_HEIGHT,
          windX: 0,
          windY: 0
        },
        turnNumber
      });

      if (!snapshot.enemyTracks.length) {
        statusEl.textContent = "CPU has no living targets";
        changeTurn();
        return;
      }

      const muzzleOrigins = [];
      for (let angleDegrees = 0; angleDegrees < 360; angleDegrees += 1) {
        const muzzle = character.muzzlePosition(angleDegrees * Math.PI / 180);
        muzzleOrigins.push({ angleDegrees, x: muzzle.x, y: muzzle.y });
      }

      const solutions = AiTargetSolver.solve(snapshot, {
        muzzleOrigins,
        gravity: GRAVITY,
        timeStep: FIXED_STEP,
        maxTime: 6,
        maxNearMissDistance: 2.25,
        recentImpacts: aiRecentMisses,
        recentImpactRadius: 1.5
      });
      const errorBands = Object.fromEntries(
        Array.from(aimPlans, ([targetId, plan]) => [
          targetId,
          Number.isFinite(plan.errorBand) ? plan.errorBand : 0
        ])
      );
      const shot = AiTargetSolver.selectSolution(solutions, {
        difficulty: aiDifficulty,
        errorBands,
        seed: String(seed) + ":" + String(turnNumber) + ":" + shooter.id
      });

      // The normal solver owns ordinary aiming. Special attacks use their
      // dedicated tactical evaluator; this layer compares their value with
      // the verified normal shot and a safe movement proposal.
      const normalExpectedDamage = shot
        ? (shot.hit ? 30 : Math.max(1, 30 * (1 - shot.closestApproach / 2.25)))
        : 0;
      const normalAttack = shot ? {
        type: "attack",
        attackType: "normal",
        score: normalExpectedDamage,
        expectedDamage: normalExpectedDamage,
        knockoffScore: 0,
        indirectScore: 0,
        targetId: shot.targetId,
        normalShot: true,
        reason: shot.hit
          ? "A physics-verified direct hit is available"
          : "A physics-verified controlled near miss is available"
      } : null;
      const special = WeaponSystem.specialFor(character.characterId);
      const preferredRangeByBehavior = {
        shotgun: 3.8,
        flamethrower: 4.5,
        shockwave: 4.5,
        'terrain-saw': 7,
        sniper: 18,
        'machine-gun': 16,
        homing: 12,
        ricochet: 12
      };
      const preferredRange = preferredRangeByBehavior[special?.behavior] || 12;
      const specialAttacks = AiSpecialPlanner.evaluateSpecials(snapshot, {
        characterId: character.characterId,
        specialCooldown: character.weaponState?.specialCooldown || 0,
        difficulty: aiDifficulty,
        muzzleOrigins
      });
      const movementResult = AiMovement.evaluateMovement(snapshot, {
        preferredRange
      });
      const decision = AiDecision.chooseAction({
        attacks: [...(normalAttack ? [normalAttack] : []), ...specialAttacks],
        movement: movementResult,
        difficulty: aiDifficulty,
        seed: String(seed) + ":" + String(turnNumber) + ":" + shooter.id + ":decision"
      });

      console.info("[CPU decision]", {
        turnNumber,
        actor: shooter,
        selected: decision.action?.type || "end-turn",
        reason: decision.reason,
        candidates: decision.candidates.map(candidate => ({
          type: candidate.type,
          behavior: candidate.action?.specialBehavior || candidate.action?.attackType || candidate.action?.reason,
          score: candidate.action?.score ?? candidate.action?.rawBenefit,
          utility: candidate.utility,
          selected: candidate.selected
        })),
        movement: movementResult.action ? {
          direction: movementResult.action.direction,
          distance: movementResult.action.distance,
          destination: movementResult.action.destination,
          reason: movementResult.action.reason
        } : null
      });

      if (decision.action?.type === "attack" &&
          decision.action.attackType === "special") {
        const specialAttack = decision.action;
        if (Number.isFinite(specialAttack.angleDegrees)) {
          angleInput.value = String(Math.round(specialAttack.angleDegrees));
        }
        if (Number.isFinite(specialAttack.power)) {
          powerInput.value = String(Math.round(specialAttack.power));
        }
        setAimLabels();
        saveActiveAim();
        statusEl.textContent = "CPU using " +
          (WeaponSystem.specialFor(character.characterId)?.name || "special attack") +
          " — " + specialAttack.reason;
        aiExecutingAction = true;
        fire("special");
        aiExecutingAction = false;
        if (!projectile && !pendingTurnChange && activeAction !== "attack") changeTurn();
        return;
      }

      if (decision.action?.type === "move") {
        const move = decision.action;
        tapMoveDirection = move.direction;
        tapMoveRemaining = Math.max(0.2, move.distance / 2.7);
        aiMovementAutoEnd = true;
        aiMoveProgressElapsed = 0;
        aiMoveLastX = shooterPosition.x;
        aiMoveStartX = shooterPosition.x;
        aiMoveNoProgress = 0;
        statusEl.textContent = "CPU repositioning — " + move.reason;
        return;
      }

      console.info("[CPU targeting]", {
        turnNumber,
        shooter: { id: snapshot.actor.id, x: snapshot.actor.x, y: snapshot.actor.y },
        targets: snapshot.enemyTracks.map(target => ({
          id: target.id, x: target.lastKnown.x, y: target.lastKnown.y,
          aimOffset: aimPlans.get(target.id)?.offsetX,
          errorBand: aimPlans.get(target.id)?.errorBand
        })),
        solutions: solutions.slice(0, 4).map(solution => ({
          targetId: solution.targetId,
          angleDegrees: solution.angleDegrees,
          power: solution.power,
          directFire: solution.directFire,
          targetDistance: solution.targetDistance,
          repeatImpact: solution.repeatImpact,
          nearestRecentImpact: solution.nearestRecentImpact,
          closestApproach: solution.closestApproach,
          hit: solution.hit,
          estimatedPass: solution.estimatedPass,
          estimatedImpact: solution.estimatedImpact
        })),
        selected: shot
      });

      if (!shot) {
        statusEl.textContent = "CPU could not find a clear shot";
        changeTurn();
        return;
      }

      angleInput.value = String(Math.round(shot.angleDegrees));
      powerInput.value = String(Math.round(shot.power));
      setAimLabels();
      saveActiveAim();
      statusEl.textContent = "CPU firing at " + shot.targetId +
        (shot.directFire ? " — straight shot" : " — lob shot") +
        (shot.hit ? " — direct hit" :
          " — " + shot.closestApproach.toFixed(2) + "u controlled miss");
      const actualTarget = opponents.find(item =>
        String(item.team) + "-" + String(item.number) === shot.targetId
      );
      const aimPlan = aimPlans.get(shot.targetId);
      aiPendingShotLearning = actualTarget && aimPlan ? {
        key: aimPlan.key,
        targetId: shot.targetId,
        targetPosition: {
          x: actualTarget.body.getPosition().x,
          y: actualTarget.body.getPosition().y
        },
        selectedAngle: shot.angleDegrees,
        selectedPower: shot.power,
        predictedPass: shot.estimatedPass
      } : null;
      aiExecutingAction = true;
      fire("normal");
      aiExecutingAction = false;
      if (projectile && aiPendingShotLearning) {
        aiAimController.recordShot(aiPendingShotLearning.key);
      } else {
        aiPendingShotLearning = null;
      }
      if (!projectile && !pendingTurnChange && activeAction !== "attack") changeTurn();
    } catch (error) {
      aiExecutingAction = false;
      console.error("[CPU targeting failure]", {
        turnNumber,
        actor: character?.displayName,
        position: character?.body?.getPosition?.(),
        error
      });
      statusEl.textContent = "CPU could not complete a shot: " +
        (error?.message || "targeting error");
      changeTurn();
    }
  }

  function fitButtonLabels(container) {
    if (!container) return;
    const buttons = Array.from(container.querySelectorAll("button:not([hidden])"))
      .sort((a, b) => b.textContent.trim().length - a.textContent.trim().length);
    for (const button of buttons) {
      button.style.fontSize = "";
      const baseSize = Number.parseFloat(getComputedStyle(button).fontSize) || 12;
      let size = baseSize;
      while (size > 8 && (button.scrollWidth > button.clientWidth + 1 ||
             button.scrollHeight > button.clientHeight + 1)) {
        size -= 0.5;
        button.style.fontSize = size + "px";
      }
    }
  }

  function updateHud() {
    const active = activeCharacter();
    activeNameEl.textContent = gameOver
      ? matchResult
      : active ? active.displayName.toUpperCase() + " — YOUR TURN" : "—";
    activeNameEl.style.color = active ? (active.team === 0 ? "#76baff" : "#ff8982") : "#edf2f5";
    seedLabel.textContent = "Seed " + seed;
    hazardsButton.textContent = "Hazards: " + (hazardsEnabled ? "On" : "Off");
    hazardsButton?.setAttribute?.("aria-pressed", String(hazardsEnabled));
    const special = WeaponSystem.specialFor(active?.characterId);
    const specialReady = special && WeaponSystem.isImplemented(active.characterId);
    const cooldown = active?.weaponState?.specialCooldown || 0;
    const availableCharges = Math.max(0, 2 - cooldown);
    fireButton.textContent = "Fire";
    if (special) {
      specialButton.innerHTML = `<span class="special-label">${special.name}</span><span class="special-charge-dots" aria-hidden="true"><i class="special-charge ${availableCharges >= 1 ? "is-ready" : ""}"></i><i class="special-charge ${availableCharges >= 2 ? "is-ready" : ""}"></i></span>`;
      const stateLabel = !specialReady ? "Coming soon" : cooldown ? `Ready in ${cooldown} turns` : "Ready";
      specialButton.setAttribute?.("aria-label", `Special: ${special.name}. ${stateLabel}`);
      specialButton.title = `Special: ${special.name} — ${stateLabel}`;
    } else {
      specialButton.textContent = "No special";
      specialButton.setAttribute?.("aria-label", "No special ability");
      specialButton.removeAttribute?.("title");
    }
    fireButton.classList?.remove?.("is-selected");
    specialButton.classList?.toggle?.("is-selected", selectedAttackType === "special");
    specialButton.setAttribute?.("aria-pressed", String(selectedAttackType === "special"));
    const cpuControlled = gameMode === "cpu" && active?.team === 1;
    fireButton.disabled = cpuControlled || !canAct(active) || activeAction === "move" || activeAction === "attack" || Boolean(projectile);
    specialButton.disabled = cpuControlled || !specialReady || !WeaponSystem.canUseSpecial(active?.weaponState) || !canAct(active) || activeAction === "move" || activeAction === "attack" || Boolean(projectile);
    endTurnButton.disabled = cpuControlled || !canAct(active) || Boolean(projectile) || scatterPellets.length > 0 || clusterBombs.length > 0 || pendingTurnChange;
  }

  function evaluateMatchOutcome() {
    const blueAlive = characters.some(character => !character.eliminated && character.team === 0);
    const redAlive = characters.some(character => !character.eliminated && character.team === 1);
    const result = CombatRules.resolveMatchOutcome(blueAlive, redAlive);
    if (result === null) return false;

    gameOver = true;
    matchResult = result;
    statusEl.textContent = result === "Draw" ? "Match draw" : result + " team wins";
    updateHud();
    return true;
  }

  function buildAngleDial() {
    if (angleDialBuilt || !angleDialScale) return;
    const svgNS = "http://www.w3.org/2000/svg";
    for (let degrees = -3600; degrees <= 3600; degrees += 5) {
      const x = degrees * ANGLE_DIAL_PIXELS_PER_DEGREE;
      const normalized = ((degrees % 360) + 360) % 360;
      const major = normalized % 10 === 0;
      const tick = document.createElementNS(svgNS, "line");
      tick.setAttribute("x1", x);
      tick.setAttribute("x2", x);
      tick.setAttribute("y1", "0");
      tick.setAttribute("y2", major ? "12" : "6");
      tick.setAttribute("stroke", "#17200b");
      tick.setAttribute("stroke-width", major ? "2" : "1");
      angleDialScale.appendChild(tick);
      if (major) {
        const label = document.createElementNS(svgNS, "text");
        label.setAttribute("x", x);
        label.setAttribute("y", "29");
        label.setAttribute("text-anchor", "middle");
        label.setAttribute("font-size", "11");
        label.setAttribute("font-weight", "800");
        label.setAttribute("fill", "#17200b");
        label.textContent = normalized + "°";
        angleDialScale.appendChild(label);
      }
    }
    angleDialBuilt = true;
  }

  function renderAngleDial() {
    angleDialScale.setAttribute("transform",
      "translate(" + (ANGLE_DIAL_CENTER - angleDialCurrent * ANGLE_DIAL_PIXELS_PER_DEGREE) + ",0)");
    const needleTilt = Math.max(-7, Math.min(7, angleDialVelocity * 0.03));
    angleDial.querySelector(".angle-dial-needle")
      ?.setAttribute("transform", "rotate(" + needleTilt + "," + ANGLE_DIAL_CENTER + ",0)");
  }

  function animateAngleDial(now) {
    const dt = Math.min((now - (angleDialLastFrame || now)) / 1000, 0.05);
    angleDialLastFrame = now;
    const displacement = angleDialCurrent - angleDialTarget;
    const springForce = -(150 * ANGLE_DIAL_TENSION) * displacement;
    const dampingForce = -(26 * ANGLE_DIAL_DAMPING) * angleDialVelocity;
    angleDialVelocity += (springForce + dampingForce) * dt;
    angleDialCurrent += angleDialVelocity * dt;
    if (Math.abs(angleDialCurrent - angleDialTarget) < 0.015 &&
        Math.abs(angleDialVelocity) < 0.08) {
      angleDialCurrent = angleDialTarget;
      angleDialVelocity = 0;
      renderAngleDial();
      angleDialAnimating = false;
      angleDialLastFrame = 0;
      return;
    }
    renderAngleDial();
    requestAnimationFrame(animateAngleDial);
  }

  function updateAngleDial() {
    if (!angleDial || !angleDialScale ||
        typeof document.createElementNS !== "function") return;
    buildAngleDial();
    const normalizedAngle = ((Number(angleInput.value) || 0) % 360 + 360) % 360;
    angleDialTarget = normalizedAngle + 360 * Math.round((angleDialTarget - normalizedAngle) / 360);
    angleDial.setAttribute("aria-valuenow", String(Math.round(normalizedAngle)));
    if (!angleDialAnimating) {
      angleDialAnimating = true;
      angleDialLastFrame = 0;
      requestAnimationFrame(animateAngleDial);
    }
  }

  function setAimLabels() {
    angleValue.value = angleInput.value + "°";
    powerValue.value = powerInput.value + "%";
    updateAngleDial();
  }

  function isGrounded(character) {
    return character.mode === "active"
      ? character.active.grounded()
      : character.rig.legs.some(leg => CharacterRig.isGroundContact(leg.foot));
  }

  function moveActive() {
    const character = activeCharacter();
    if (gameMode === "cpu" && character?.team === 1 && !aiMovementAutoEnd) return;
    if (!canMove(character) || activeAction === "attack") return;
    const heldDirection = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    let direction = heldDirection || (tapMoveRemaining > 0 ? tapMoveDirection : 0);
    const requestedDirection = direction;
    if (tapMoveRemaining > 0) {
      tapMoveRemaining = Math.max(0, tapMoveRemaining - FIXED_STEP);
      if (tapMoveRemaining === 0) tapMoveDirection = 0;
    }

    if (direction) {
      const position = character.body.getPosition();
      const blocked = characters.some(other => {
        if (other === character || other.eliminated) return false;
        const otherPosition = other.body.getPosition();
        const dx = otherPosition.x - position.x;
        const dy = Math.abs(otherPosition.y - position.y);
        return dx * direction > 0 && Math.abs(dx) < 0.58 && dy < 1.25;
      });
      if (blocked) direction = 0;
    }

    if ((requestedDirection || jumpBufferTime > 0) && activeAction !== "move") {
      activeAction = "move";
      statusEl.textContent = "Movement action — firing is locked until the next turn";
      updateHud();
    }

    character.setMove(direction, FIXED_STEP);
    if (aiMovementAutoEnd) {
      aiMoveProgressElapsed += FIXED_STEP;
      if (aiMoveProgressElapsed >= 0.3) {
        const currentX = character.body.getPosition().x;
        const progress = Math.abs(currentX - aiMoveLastX);
        if (progress < 0.08) aiMoveNoProgress++;
        else aiMoveNoProgress = 0;
        aiMoveLastX = currentX;
        aiMoveProgressElapsed = 0;
        // A blocked route must not consume the whole turn budget. Two
        // consecutive checks without meaningful horizontal progress end it.
        if (aiMoveNoProgress >= 2) {
          tapMoveRemaining = 0;
          statusEl.textContent = "CPU movement stopped — route blocked";
        }
      }
    }
    const grounded = isGrounded(character);
    character.grounded = grounded;
    if (grounded) coyoteTime = 0.12;
    else coyoteTime = Math.max(0, coyoteTime - FIXED_STEP);

    if (jumpQueued) jumpBufferTime = 0.16;
    else jumpBufferTime = Math.max(0, jumpBufferTime - FIXED_STEP);

    if (jumpBufferTime > 0 && coyoteTime > 0) {
      if (character.jump()) {
        jumpBufferTime = 0;
        coyoteTime = 0;
        jumpQueued = false;
      }
    }
    if (aiMovementAutoEnd && tapMoveRemaining <= 0 && activeAction === "move") {
      aiMovementAutoEnd = false;
      aiMoveProgressElapsed = 0;
      aiMoveNoProgress = 0;
      tapMoveDirection = 0;
      changeTurn();
    }
  }

  function applySpecialDamage(attacker, target, damage, label) {
    if (!target || target.eliminated || damage <= 0) return;
    const applied = Math.min(target.health, damage);
    target.health = Math.max(0, target.health - damage);
    CombatRules.recordDamage(attacker, target, applied);
    const p = target.body.getPosition();
    const pelletPopup = label === "shotgun" || label === "machine-gun" || label === "scatter";
    damagePopups.push({
      x: p.x + (pelletPopup ? (Math.random() - 0.5) * 1.15 : 0),
      y: p.y + 0.9 + (pelletPopup ? Math.random() * 0.9 : 0),
      damage: applied, direct: true, expires: performance.now() + 1100
    });
    if (target.health <= 0) {
      target.eliminated = true;
      CombatRules.recordElimination(attacker, target);
      target.destroy();
    }
    return applied;
  }

  function tickFlameEffects(deltaSeconds) {
    for (let index = activeFlames.length - 1; index >= 0; index--) {
      const flame = activeFlames[index];
      if (flame.target.eliminated || flame.source.eliminated || flame.ticksRemaining <= 0) {
        activeFlames.splice(index, 1);
        continue;
      }
      flame.timeToNextTick -= deltaSeconds;
      while (flame.timeToNextTick <= 0 && flame.ticksRemaining > 0) {
        applySpecialDamage(flame.source, flame.target, flame.damagePerTick, "flamethrower");
        flame.ticksRemaining--;
        flame.timeToNextTick += flame.tickIntervalSeconds || 0.5;
      }
      if (flame.ticksRemaining <= 0) activeFlames.splice(index, 1);
    }
  }

  function resolveInstantSpecial(character, special, angle) {
    const behavior = special?.behavior;
    if (!["terrain-saw", "fortify", "flamethrower", "shockwave", "disintegration-ray"].includes(behavior)) return false;
    if (!WeaponSystem.useAttack(character.weaponState, "special")) return true;
    const origin = character.body.getPosition();
    const direction = { x: Math.cos(angle), y: Math.sin(angle) };
    const inCone = (target, range, degrees) => {
      const p = target.body.getPosition();
      const dx = p.x - origin.x, dy = p.y - origin.y;
      const distance = Math.hypot(dx, dy);
      if (distance > range || distance < 0.05) return false;
      const dot = (dx * direction.x + dy * direction.y) / distance;
      return dot >= Math.cos(degrees * Math.PI / 360);
    };
    let affected = 0;
    if (behavior === "terrain-saw") {
      const range = special.range || 12;
      const steps = Math.ceil(range / 0.045);
      let removed = 0;
      for (let step = 0; step <= steps; step++) {
        const distance = range * step / steps;
        const x = origin.x + direction.x * distance;
        const y = origin.y + 0.65 + direction.y * distance;
        const cellX = Math.floor(x / terrainSystem.cellSize);
        const cellY = Math.floor((y - terrainSystem.originY) / terrainSystem.cellSize);
        removed += terrainSystem.carveCircle(x, y, 0.48, true);
      }
      let sawTarget = null, sawTargetDistance = Infinity;
      for (const target of characters) {
        if (target === character || target.eliminated) continue;
        const p = target.body.getPosition();
        const tx = p.x - origin.x, ty = p.y - (origin.y + 0.65);
        const along = tx * direction.x + ty * direction.y;
        const across = Math.abs(tx * direction.y - ty * direction.x);
        if (along >= 0 && along <= range && across <= 0.48 && along < sawTargetDistance) {
          sawTarget = target; sawTargetDistance = along;
        }
      }
      if (removed) rebuildTerrain();
      if (sawTarget) applySpecialDamage(character, sawTarget, special.damage || 5, "terrain-saw");
      activeSpecialEffects.push({ type: "saw", x: origin.x, y: origin.y + 0.65, angle, range, started: performance.now(), duration: 680 });
      turnCameraHoldUntil = performance.now() + 1680;
      cameraHoldUntil = turnCameraHoldUntil;
      statusEl.textContent = "Saw cut through " + removed + " terrain cells";
    } else if (behavior === "fortify") {
      const before = character.health;
      character.maxHealth = special.bonusHealthCap || 125;
      character.health = Math.min(character.maxHealth, character.health + special.bonusHealth);
      const gained = character.health - before;
      if (gained > 0) damagePopups.push({ x: origin.x, y: origin.y + 1.1, damage: gained, positive: true, expires: performance.now() + 1100 });
      activeSpecialEffects.push({ type: "fortify", x: origin.x, y: origin.y, started: performance.now(), duration: 950 });
      turnCameraHoldUntil = performance.now() + 1950;
      cameraHoldUntil = turnCameraHoldUntil;
      statusEl.textContent = character.displayName + " fortified: +" + gained + " health";
    } else if (behavior === "shockwave") {
      activeSpecialEffects.push({ type: "shockwave", x: origin.x, y: origin.y, started: performance.now(), duration: 780 });
      const shockwaveFocus = [];
      for (const target of characters) {
        if (target === character || target.eliminated) continue;
        const p = target.body.getPosition();
        const dx = p.x - origin.x, dy = p.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (distance > special.radius) continue;
        const falloff = Math.max(0.25, 1 - distance / special.radius);
        const impulse = V(dx / Math.max(0.1, distance) * special.knockback * falloff,
          dy / Math.max(0.1, distance) * special.knockback * falloff + 1.2);
        target.enterRagdoll(impulse, null);
        if (target.rig) applyBlastToRig(target.rig, origin, special.knockback * falloff, special.radius);
        shockwaveFocus.push(target);
        affected++;
      }
      shotRagdollFocus = shockwaveFocus.filter(target => !target.eliminated);
      turnSettleCharacters = shotRagdollFocus.slice();
      turnCameraHoldUntil = performance.now() + 1000;
      cameraHoldUntil = Number.POSITIVE_INFINITY;
      statusEl.textContent = "Shockwave: " + affected + " combatants knocked back";
    } else if (behavior === "flamethrower") {
      const range = special.range;
      const degrees = special.coneDegrees;
      activeSpecialEffects.push({ type: "flamethrower", x: origin.x, y: origin.y + 0.65, angle, range, coneDegrees: degrees, started: performance.now(), duration: 1500 });
      turnCameraHoldUntil = performance.now() + 3200;
      cameraHoldUntil = turnCameraHoldUntil;
      const damage = behavior === "flamethrower" ? special.damagePerTick * special.ticks : special.damage;
      const flameCenter = V(origin.x + direction.x * range * 0.55, origin.y + 0.65 + direction.y * range * 0.55);
      const ignited = behavior === "flamethrower"
        ? (hazards?.triggerTypeWithin(flameCenter, range * 0.48, "explosive-barrel") || [])
        : [];
      pendingHazardBlasts.push(...ignited);
      if (pendingHazardBlasts.length) pendingImpact = true;
      for (const target of characters) {
        if (target === character || target.eliminated || !inCone(target, range, degrees)) continue;
        // The cone is blocked by solid terrain; a short ray check prevents hits through walls.
        const p = target.body.getPosition();
        let blocked = false;
        world.rayCast(V(origin.x, origin.y + 0.65), V(p.x, p.y + 0.65), fixture => {
          if (fixture.getBody().getUserData()?.kind === "terrain") { blocked = true; return 0; }
          return -1;
        });
        if (blocked) continue;
        if (behavior === "flamethrower") {
          const distance = Math.hypot(p.x - origin.x, p.y - (origin.y + 0.65));
          activeFlames.push({
            source: character, target,
            damagePerTick: distance <= (special.innerRange || 2.7)
              ? (special.innerDamagePerTick || 10) : special.damagePerTick,
            tickIntervalSeconds: special.tickIntervalSeconds,
            ticksRemaining: special.ticks, timeToNextTick: special.tickIntervalSeconds
          });
        } else {
          applySpecialDamage(character, target, damage, behavior);
          if (target.rig && !target.eliminated) target.enterRagdoll(V(direction.x * 5, direction.y * 3 + 1), null);
        }
        affected++;
      }
      statusEl.textContent = behavior === "flamethrower"
        ? "Flamethrower: " + affected + " targets — 10 damage per tick up close, 5 farther away"
        : "Shotgun: " + affected + " combatants hit for up to " + damage + " damage";
    } else if (behavior === "disintegration-ray") {
      let removed = 0;
      const steps = 72;
      const halfAngle = special.coneDegrees * Math.PI / 360;
      const angularSteps = 30;
      const baseAngle = Math.atan2(direction.y, direction.x);
      for (let step = 1; step <= steps; step++) {
        const distance = special.range * step / steps;
        const radius = 0.14 + 0.06 * (step / steps);
        for (let ray = 0; ray <= angularSteps; ray++) {
          const angleOffset = -halfAngle + (ray / angularSteps) * halfAngle * 2;
          const rayAngle = baseAngle + angleOffset;
          removed += terrainSystem.carveCircle(
            origin.x + Math.cos(rayAngle) * distance,
            origin.y + 0.65 + Math.sin(rayAngle) * distance,
            radius, true
          );
        }
      }
      if (removed) rebuildTerrain();
      activeSpecialEffects.push({ type: "disintegration", x: origin.x, y: origin.y + 0.65, angle, range: special.range, coneDegrees: special.coneDegrees, started: performance.now(), duration: 1000 });
      turnCameraHoldUntil = performance.now() + 1000;
      cameraHoldUntil = turnCameraHoldUntil;
      statusEl.textContent = "Disintegration Ray erased " + removed + " terrain cells";
    }
    evaluateMatchOutcome();
    updateHud();
    if (!gameOver) changeTurn();
    return true;
  }

  function fire(attackType = "normal") {
    const character = activeCharacter();
    if (gameMode === "cpu" && character?.team === 1 && !aiExecutingAction) return;
    if (attackType === "special" && !WeaponSystem.canUseSpecial(character?.weaponState)) return;
    if (!canAct(character) || character !== activeCharacter() || projectile || pendingTurnChange ||
        activeAction === "move" || activeAction === "attack") return;
    const angle = Number(angleInput.value) * Math.PI / 180;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    if (gameMode === "cpu" && aiExecutingAction) {
      console.info("[CPU projectile launch]", {
        actor: character?.displayName, angleDegrees: Number(angleInput.value),
        direction: { x: dx, y: dy }, power: Number(powerInput.value)
      });
    }
    const requestedSpecial = attackType === "special" ? WeaponSystem.specialFor(character.characterId) : null;
    if (requestedSpecial && requestedSpecial.behavior !== "terrain-saw" && resolveInstantSpecial(character, requestedSpecial, angle)) return;
    // Use the same pose-derived muzzle exposed to the solver. This matters
    // especially for ragdolls, where the firing hand can be far from the
    // active-body muzzle.
    if (typeof character.muzzlePosition !== "function") return;
    const muzzle = character.muzzlePosition(angle);
    // The solver and live fire now share one exact terrain-mask clearance
    // function, so a predicted launch cannot be refused by a second,
    // differently-sized collision test.
    const clearLaunch = AiTrajectory.findClearLaunchOrigin(
      muzzle, Number(angleInput.value), terrainSystem, 0.13, 1.89
    );
    if (!clearLaunch) {
      statusEl.textContent = "Shot blocked by terrain — adjust your angle or position";
      if (gameMode === "cpu" && aiExecutingAction) {
        console.warn("[CPU launch rejected]", {
          actor: character.displayName,
          angleDegrees: Number(angleInput.value),
          muzzle,
          reason: "No clear launch point within 1.88 units"
        });
      }
      return;
    }
    if (!WeaponSystem.useAttack(character.weaponState, attackType)) return;
    const special = attackType === "special" ? WeaponSystem.specialFor(character.characterId) : null;
    activeAction = "attack";
    updateHud();
    const start = V(clearLaunch.x, clearLaunch.y);
    if (gameMode === "cpu" && aiExecutingAction) {
      console.info("[CPU launch verification]", {
        angleDegrees: Number(angleInput.value),
        power: Number(powerInput.value),
        muzzle,
        launch: { x: start.x, y: start.y, clearance: clearLaunch.distance },
        targetId: aiPendingShotLearning?.targetId,
        predictedPass: aiPendingShotLearning?.predictedPass
      });
    }
    if (special?.behavior === "machine-gun") {
      activeAction = "attack";
      const shots = Array.from({ length: special.projectileCount }, (_, index) => {
        const body = world.createBody({
          type: "dynamic",
          position: V(start.x + dx * index * 0.16, start.y + dy * index * 0.16),
          bullet: true, linearDamping: 0, gravityScale: 0,
          userData: { kind: "scatter-pellet" }
        });
        const fixture = body.createFixture({
          shape: new P.Circle(0.055), density: 0.12, restitution: 0.02, friction: 0.02,
          filterGroupIndex: character.collisionGroup
        });
        fixture.setUserData({ kind: "scatter-pellet" });
        fixture.setSensor(true);
        const speed = POWER_100_SPEED * 0.75;
        body.setLinearVelocity(V(dx * speed, dy * speed));
        return {
          body, previous: V(body.getPosition().x, body.getPosition().y),
          owner: character, damage: 10, style: "machine-gun"
        };
      });
      scatterPellets = shots;
      scatterVolleyStyle = "machine-gun";
      turnSettleHoldDuration = 1000;
      machineGunCameraTarget = shots[0].body;
      machineGunCameraMode = "machine-gun";
      machineGunDamageByTarget.clear(); machineGunDirection = { x: dx, y: dy };
      shotRagdollFocus = [];
      turnSettleCharacters = null;
      turnCameraHoldUntil = performance.now() + 1600;
      cameraHoldUntil = turnCameraHoldUntil;
      activeSpecialEffects.push({ type: "machine-gun-burst", x: start.x, y: start.y, angle, started: performance.now(), duration: 620 });
      statusEl.textContent = "Machine Gun — five straight rounds fired";
      updateHud();
      return;
    }
    if (special?.behavior === "scatter" || special?.behavior === "shotgun") {
      activeAction = "attack";
      const scatter = special.behavior === "scatter";
      if (scatter) scatterCameraPoints = [];
      if (!scatter) {
        shotgunDamageByTarget = new Map();
        shotgunPelletHits = new Map();
        shotgunKnockbackApplied = new Set();
        shotgunDirection = { x: dx, y: dy };
      }
      shotRagdollFocus = [];
      turnSettleCharacters = null;
      turnCameraHoldUntil = performance.now() + 1600;
      cameraHoldUntil = turnCameraHoldUntil;
      const powers = scatter
        ? WeaponSystem.scatterPowers(Number(powerInput.value))
        : Array.from({ length: 25 }, () => 100);
      const spread = scatter ? [-2, -1, 0, 1, 2].map(v => v * Math.PI / 180) : powers.map((_, index) => (index / (powers.length - 1) - 0.5) * 40 * Math.PI / 180);
      scatterVolleyStyle = scatter ? "scatter" : "shotgun";
      turnSettleHoldDuration = scatter ? 1000 : 0;
      scatterPellets = powers.map((power, index) => {
        const pelletAngle = angle + spread[index];
        const pelletDx = Math.cos(pelletAngle), pelletDy = Math.sin(pelletAngle);
        const pellet = world.createBody({
          type: "dynamic", position: start, bullet: true, linearDamping: 0,
          gravityScale: scatter ? 1 : 0,
          userData: { kind: "scatter-pellet" }
        });
        const fixture = pellet.createFixture({
          shape: new P.Circle(special.behavior === "shotgun" ? 0.06 : 0.075),
          density: 0.12, restitution: 0.05, friction: 0.05,
          filterGroupIndex: character.collisionGroup
        });
        fixture.setUserData({ kind: "scatter-pellet" });
        fixture.setSensor(true);
        const speed = POWER_100_SPEED * (power / 100) * (scatter ? 1 : 1.0);
        pellet.setLinearVelocity(V(pelletDx * speed, pelletDy * speed));
        return {
          body: pellet, previous: V(start.x, start.y), owner: character,
          damage: scatter ? 10 : 2, style: scatter ? "scatter" : "shotgun"
        };
      });
      if (scatter) {
        machineGunCameraTarget = scatterPellets[Math.floor(scatterPellets.length / 2)]?.body || null;
        machineGunCameraMode = "scatter";
      }
      statusEl.textContent = scatter
        ? "Scatter Shot — five rounds fired together"
        : "Shotgun — twenty-five pellets fired together";
      updateHud();
      return;
    }
    const straightShot = ["sniper", "shotgun", "machine-gun", "ricochet", "terrain-saw"].includes(requestedSpecial?.behavior);
    const body = world.createBody({
      type: "dynamic",
      position: start,
      bullet: true,
      linearDamping: 0,
      gravityScale: straightShot && requestedSpecial?.behavior !== "ricochet" ? 0 : 1,
      userData: { kind: "projectile" }
    });
    const isBuzzsaw = special?.behavior === "ricochet";
    const isTerrainSaw = special?.behavior === "terrain-saw";
    const fixture = body.createFixture({
      shape: new P.Circle(isBuzzsaw || isTerrainSaw ? 0.19 : 0.105), density: isBuzzsaw || isTerrainSaw ? 0.28 : 0.18,
      restitution: isBuzzsaw || isTerrainSaw ? 0.02 : 0.18, friction: isBuzzsaw || isTerrainSaw ? 0.04 : 0.2,
      filterGroupIndex: character.collisionGroup
    });
    fixture.setUserData({ kind: "projectile" });
    if (special?.behavior === "bunker-buster" || isTerrainSaw || isBuzzsaw) fixture.setSensor(true);
    const baseAimPower = Number(powerInput.value);
    const scatterPowers = special?.behavior === "scatter" ? WeaponSystem.scatterPowers(baseAimPower) : null;
    const launchPower = scatterPowers ? scatterPowers[0]
      : special?.behavior === "grenade" ? WeaponSystem.rangeAdjustedPower(baseAimPower, special.rangeMultiplier)
      : straightShot ? 100 : baseAimPower;
    const speedMultiplier = special?.behavior === "terrain-saw" ? 1.25
      : special?.behavior === "sniper" ? 1.8
      : special?.behavior === "machine-gun" ? 0.75
      : special?.behavior === "ricochet" ? (special.speedMultiplier || 0.65)
      : special?.behavior === "shotgun" ? 1.0 : 1;
    const speed = POWER_100_SPEED * (launchPower / 100) * speedMultiplier;
    body.setLinearVelocity(V(dx * speed, dy * speed));
    projectileBurstQueue = special?.behavior === "scatter"
      ? scatterPowers.slice(1).map(value => ({ power: value }))
      : special?.behavior === "machine-gun"
        ? Array.from({ length: special.projectileCount - 1 }, () => ({ power: 100 }))
        : special?.behavior === "shotgun"
          ? Array.from({ length: 8 }, (_, index) => ({
              power: 100, angle: angle + ((index / 7) - 0.5) * special.coneDegrees * Math.PI / 180
            }))
          : [];
    projectileBurstAngle = angle;
    projectileBurstOwner = projectileBurstQueue.length ? character : null;
    projectileBurstBehavior = projectileBurstQueue.length ? special.behavior : null;
    projectileBurstStart = projectileBurstQueue.length ? { x: start.x, y: start.y } : null;
    projectileCameraTracking = true;
    projectileLaunchPoint = V(start.x, start.y);
    projectile = body;
    projectileOwner = character;
    projectileAttackType = attackType;
    projectileAttackBehavior = special?.behavior || null;
    projectileVelocity = { x: dx * speed, y: dy * speed };
    projectileBouncesRemaining = isBuzzsaw ? 1 : 0;
    projectilePenetrationRemaining = special?.behavior === "bunker-buster" ? special.penetrationDistance : 0;
    projectileDistanceTravelled = 0;
    projectileHomingActivated = false;
    projectileHomingTarget = null;
    shotCameraStarted = performance.now();
    shotCameraStartZoom = cameraZoom;
    shotPredictedImpact = predictTerrainImpact(start, { x: dx * speed, y: dy * speed });
    shotCameraLaunchY = start.y;
    shotCameraApexY = start.y + (dy * speed > 0
      ? (dy * speed) * (dy * speed) / (2 * GRAVITY)
      : 0);
    shotCameraOverviewZoom = shotCameraFrame(
      start, { x: dx * speed, y: dy * speed }, shotPredictedImpact
    ).zoom;
    // Keep the current gameplay zoom at launch. The shot camera will pull
    // back progressively as the projectile climbs toward its ballistic apex.
    cameraTransitionPhase = "shot";
    projectilePrevious = V(start.x, start.y);
    impactPoint = null;
    projectileHit = null;
    pendingImpact = false;
    statusEl.textContent = "Projectile in flight — turn advances after impact";
    fireButton.disabled = true;
  }

  function applyDirectionalImpulseToRig(rig, direction, strength) {
    for (const piece of rig.pieces) {
      const body = piece.body;
      const mass = body.getMass();
      body.applyLinearImpulse(V(direction.x * strength * mass, direction.y * strength * mass), body.getWorldCenter(), true);
    }
  }

  function applyBlastToRig(rig, origin, strength, radius, skipBody = null, directBody = null, directPoint = null) {
    for (const piece of rig.pieces) {
      const body = piece.body;
      if (body === skipBody) continue;
      const center = body.getWorldCenter();
      const dx = center.x - origin.x;
      const dy = center.y - origin.y;
      const distance = Math.max(0.1, Math.hypot(dx, dy));
      const falloff = Math.max(0, 1 - distance / radius);
      if (falloff <= 0) continue;
      const deltaV = strength * falloff;
      const mass = body.getMass();
      const impulse = V(
        (dx / distance * deltaV) * mass,
        (dy / distance * deltaV + 0.5 * falloff) * mass
      );
      body.applyLinearImpulse(
        impulse,
        body === directBody && directPoint ? directPoint : center,
        true
      );
    }
  }

  function applyBlastToRig(rig, origin, strength, radius, skipBody = null, directBody = null, directPoint = null) {
    for (const piece of rig.pieces) {
      const body = piece.body;
      if (body === skipBody) continue;
      const center = body.getWorldCenter();
      const dx = center.x - origin.x;
      const dy = center.y - origin.y;
      const distance = Math.max(0.1, Math.hypot(dx, dy));
      const falloff = Math.max(0, 1 - distance / radius);
      if (falloff <= 0) continue;
      const deltaV = strength * falloff;
      const mass = body.getMass();
      body.applyLinearImpulse(V(
        (dx / distance * deltaV) * mass,
        (dy / distance * deltaV + 0.5 * falloff) * mass
      ), body === directBody && directPoint ? directPoint : center, true);
    }
  }

  function launchNextBurstProjectile() {
    const next = projectileBurstQueue.shift();
    const owner = projectileBurstOwner;
    if (!next || !owner || owner.eliminated) {
      projectileBurstQueue = [];
      projectileBurstOwner = null;
      projectileBurstBehavior = null;
      return false;
    }
    const angle = Number.isFinite(next.angle) ? next.angle : projectileBurstAngle;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const start = V(projectileBurstStart.x, projectileBurstStart.y);
    const body = world.createBody({
      type: "dynamic", position: start, bullet: true, linearDamping: 0,
      userData: { kind: "projectile" }
    });
    const fixture = body.createFixture({
      shape: new P.Circle(0.105), density: 0.18, restitution: 0.18, friction: 0.2,
      filterGroupIndex: owner.collisionGroup
    });
    fixture.setUserData({ kind: "projectile" });
    const straight = ["machine-gun", "shotgun"].includes(projectileBurstBehavior);
    const speedMultiplier = projectileBurstBehavior === "machine-gun" ? 4
      : projectileBurstBehavior === "shotgun" ? 3.2 : 1;
    const speed = POWER_100_SPEED * (next.power / 100) * speedMultiplier;
    if (straight) body.setGravityScale(0);
    body.setLinearVelocity(V(dx * speed, dy * speed));
    projectile = body;
    projectileOwner = owner;
    projectileAttackType = "special";
    projectileAttackBehavior = projectileBurstBehavior;
    projectileVelocity = { x: dx * speed, y: dy * speed };
    projectilePrevious = V(start.x, start.y);
    impactPoint = null;
    projectileHit = null;
    pendingImpact = false;
    projectileBouncesRemaining = next.bounces || 0;
    projectilePenetrationRemaining = 0;
    projectileHomingActivated = false;
    projectileCameraTracking = false;
    shotPredictedImpact = predictTerrainImpact(start, projectileVelocity);
    cameraTransitionPhase = "shot";
    statusEl.textContent = projectileBurstBehavior === "scatter"
      ? "Scatter Shot — next power " + next.power
      : projectileBurstBehavior === "cluster-bomblet"
        ? "Cluster bomblet " + (3 - projectileBurstQueue.length) + " of 3"
        : "Machine Gun — burst shot " + (5 - projectileBurstQueue.length) + " of 5";
    return true;
  }

  function specialForDamage(behavior) {
    return behavior === "machine-gun" ? 10 : 10;
  }

  function specialKnockback(distance, radius, strength) {
    return strength * Math.max(0, 1 - distance / radius);
  }

  function explode() {
    if (!projectile && !pendingMineBlast && !pendingHazardBlasts.length) return;
    if (projectileAttackBehavior === "terrain-saw" && sawTerrainDirty) {
      rebuildTerrain();
      sawTerrainDirty = false;
    }
    const wasShot = Boolean(projectile);
    const mineBlast = pendingMineBlast;
    const environmentalBlasts = pendingHazardBlasts.splice(0);
    pendingMineBlast = null;
    const currentPosition = projectile?.getPosition();
    const point = mineBlast ? V(mineBlast.x, mineBlast.y) : (impactPoint || currentPosition || V(environmentalBlasts[0].x, environmentalBlasts[0].y));
    const launchPoint = projectileLaunchPoint;
    const attackOwner = mineBlast ? null : projectileOwner;
    const attackType = mineBlast ? "normal" : projectileAttackType;
    const attackBehavior = mineBlast ? null : projectileAttackBehavior;
    const shotVelocity = projectileVelocity;
    if (projectile) world.destroyBody(projectile);
    projectile = null;
    projectileOwner = null;
    projectileAttackType = null;
    projectileAttackBehavior = null;
    projectileVelocity = null;
    projectileLaunchPoint = null;
    projectilePenetrationRemaining = 0;
    projectileDistanceTravelled = 0;
    projectileHomingActivated = false;
    projectilePrevious = null;
    impactPoint = null;
    const directHit = mineBlast ? null : projectileHit;
    if (wasShot && attackOwner?.team === 1 && aiPendingShotLearning) {
      const intendedTarget = characters.find(character =>
        String(character.team) + "-" + String(character.number) === aiPendingShotLearning.targetId
      );
      const currentTargetPosition = intendedTarget && !intendedTarget.eliminated
        ? intendedTarget.body.getPosition() : null;
      console.info("[CPU impact comparison]", {
        targetId: aiPendingShotLearning.targetId,
        selectedAngle: aiPendingShotLearning.selectedAngle,
        selectedPower: aiPendingShotLearning.selectedPower,
        predictedPass: aiPendingShotLearning.predictedPass,
        actualImpact: { x: point.x, y: point.y },
        targetPositionAtFire: aiPendingShotLearning.targetPosition,
        targetPositionAtImpact: currentTargetPosition
          ? { x: currentTargetPosition.x, y: currentTargetPosition.y } : null,
        directHit: directHit?.character
          ? String(directHit.character.team) + "-" + String(directHit.character.number)
          : null
      });
      const intendedTargetHit = directHit?.character &&
        String(directHit.character.team) + "-" + String(directHit.character.number) ===
          aiPendingShotLearning.targetId;
      aiAimController.recordImpact({
        key: aiPendingShotLearning.key,
        impact: { x: point.x, y: point.y },
        targetPosition: aiPendingShotLearning.targetPosition,
        hit: Boolean(intendedTargetHit)
      });
      aiPendingShotLearning = null;
    }
    projectileHit = null;

    turnCameraHoldUntil = performance.now() + 1500;
    cameraHoldUntil = turnCameraHoldUntil;
    const ragdollFocus = new Set();
    const firstHazard = directHit?.hazardId ? hazards?.trigger(directHit.hazardId) : null;
    const firstSource = firstHazard?.hazardType === "landmine" ? "landmine"
      : firstHazard ? "barrel" : mineBlast ? "landmine" : "projectile";
    if (attackBehavior === "terrain-saw" && directHit?.character && !firstHazard) {
      const target = directHit.character;
      applySpecialDamage(attackOwner, target, 40, "terrain-saw");
      if (!target.eliminated) {
        const speed = Math.max(0.001, Math.hypot(shotVelocity?.x || 0, shotVelocity?.y || 0));
        target.enterRagdoll(V(
          (shotVelocity?.x || 1) / speed * 16,
          (shotVelocity?.y || 0) / speed * 16 + 2.5
        ), point);
        if (target.rig) applyBlastToRig(target.rig, point, 9, 1.8);
        shotRagdollFocus = [target];
        turnSettleCharacters = [target];
      }
      activeSpecialEffects.push({
        type: "saw-impact", x: point.x, y: point.y,
        started: performance.now(), duration: 520
      });
      turnCameraHoldUntil = performance.now() + 1500;
      cameraHoldUntil = turnCameraHoldUntil;
      statusEl.textContent = "Saw struck " + target.displayName;
      evaluateMatchOutcome();
      updateHud();
      if (!gameOver) changeTurn();
      return;
    }
    if (attackBehavior === "cluster" && !firstHazard && shotVelocity) {
      if (directHit?.character && !directHit.character.eliminated) {
        const target = directHit.character;
        applySpecialDamage(attackOwner, target, 8, "cluster");
        if (!target.eliminated) {
          const speed = Math.max(0.001, Math.hypot(shotVelocity.x, shotVelocity.y));
          target.enterRagdoll(V(shotVelocity.x / speed * 4.2, shotVelocity.y / speed * 4.2 + 0.8), point);
          if (target.rig) applyBlastToRig(target.rig, point, 3.2, 1.8);
        }
      }
      clusterCameraActive = true; clusterCameraHoldUntil = performance.now() + 1000;
      turnCameraHoldUntil = performance.now() + 1000; cameraHoldUntil = turnCameraHoldUntil;
      const baseAngle = Math.atan2(shotVelocity.y, shotVelocity.x);
      const launchVelocity = Array.from({ length: 5 }, (_, index) => {
        const fanOffset = (index - 2) * 0.48 + (Math.random() - 0.5) * 0.18;
        const speed = 5.2 + Math.random() * 2.4;
        return {
          x: Math.cos(baseAngle + fanOffset) * speed,
          y: Math.max(2.2, Math.sin(baseAngle + fanOffset) * speed + 2.0 + Math.random() * 1.8)
        };
      });
      for (const velocity of launchVelocity) {
        const body = world.createBody({
          type: "dynamic", position: V(point.x, point.y + 0.22),
          bullet: true, linearDamping: 0.04, gravityScale: 0.72,
          userData: { kind: "cluster-bomb" }
        });
        body.createFixture({
          shape: new P.Circle(0.13), density: 0.22,
          restitution: 0.92, friction: 0.025,
          filterGroupIndex: attackOwner?.collisionGroup || 0
        });
        body.setLinearVelocity(V(velocity.x, velocity.y));
        clusterBombs.push({
          body, owner: attackOwner, expiresAt: performance.now() + 4200,
          detonate: false, previous: V(point.x, point.y + 0.22)
        });
      }
      statusEl.textContent = "Cluster split — five bomblets released";
      updateHud();
      if (!gameOver) changeTurn();
      return;
    }
    if (attackBehavior === "mine" && !firstHazard) {
      hazards?.addMine(point.x, point.y, attackOwner);
      statusEl.textContent = "Mine placed — it will detonate when a combatant approaches";
      updateHud();
      if (!gameOver) changeTurn();
      return;
    }
    let removedCells = 0;
    const blasts = environmentalBlasts.length ? environmentalBlasts.map(h => ({ point: V(h.x, h.y), directHit: null, source: "barrel" })) : [{ point: firstHazard || point, directHit: firstHazard ? null : directHit, source: firstSource }];
    if (attackBehavior === "cluster" && !firstHazard) {
      blasts.push(
        { point: V(point.x - 1.05, point.y + 0.35), directHit: null, source: "cluster" },
        { point: V(point.x + 1.05, point.y + 0.35), directHit: null, source: "cluster" }
      );
    }
    if (attackBehavior === "terrain-saw" && shotVelocity && launchPoint) {
      const dx = point.x - launchPoint.x, dy = point.y - launchPoint.y;
      const distance = Math.hypot(dx, dy), steps = Math.max(1, Math.ceil(distance / 0.07));
      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        removedCells += terrainSystem.carveCircle(launchPoint.x + dx * t, launchPoint.y + dy * t - 0.34, 0.62, true);
      }
    }
    const damageEvents = [];

    // Iterative processing keeps chain reactions bounded: a barrel is removed
    // from the hazard system the first time it is triggered.
    for (let index = 0; index < blasts.length; index++) {
      const blast = blasts[index];
      explosionEffects.push({
        x: blast.point.x, y: blast.point.y, started: performance.now(),
        duration: 820, radius: blast.source === "barrel" ? 4.4 : blast.source === "landmine" ? 2.9
          : attackBehavior === "bunker-buster" ? 6.5
          : attackBehavior === "grenade" ? 5.2
          : attackBehavior === "blastwave" ? 4.2
          : attackBehavior === "cluster-bomblet" ? 1.35 : 3.2,
        particles: Array.from({ length: blast.source === "barrel" ? 22 : 15 }, () => ({
          angle: Math.random() * Math.PI * 2,
          speed: 2.2 + Math.random() * (blast.source === "barrel" ? 6.5 : 4.5),
          size: 0.045 + Math.random() * 0.095
        }))
      });
      const craterRadius = blast.source === "barrel" ? 1.95 : blast.source === "landmine" ? 1.35
        : attackBehavior === "bunker-buster" ? 3.35
        : blast.source === "cluster" || attackBehavior === "cluster-bomblet" ? 0.52
        : ["sniper", "blastwave", "scatter", "machine-gun"].includes(attackBehavior) ? 0
        : attackBehavior === "terrain-saw" ? 0.7
        : 1.7;
      const blastRadius = blast.source === "barrel" ? 3.15 : blast.source === "landmine" ? 2.25
        : blast.source === "cluster" || attackBehavior === "cluster-bomblet" ? 1.35
        : attackBehavior === "bunker-buster" ? 6.5
        : attackBehavior === "grenade" ? 5.2
        : attackBehavior === "heavy-impact" ? 3.35
        : attackBehavior === "blastwave" ? 4.2 : 2.6;
      if (craterRadius > 0) removedCells += terrainSystem.carveCircle(blast.point.x, blast.point.y, craterRadius, attackBehavior === "terrain-saw");

      for (const character of characters) {
        if (character.eliminated) continue;
        const p = character.body.getPosition();
        const dx = p.x - blast.point.x;
        const dy = p.y - blast.point.y;
        const distance = Math.hypot(dx, dy);
        const isDirectTarget = blast.directHit?.character === character;
        let baseDamage = CombatRules.damageForHit({
          direct: isDirectTarget,
          location: isDirectTarget ? blast.directHit.location : "splash",
          distance, blastRadius
        });
        if (attackBehavior === "sniper") {
          baseDamage = isDirectTarget
            ? (blast.directHit.location === "head" ? 100 : blast.directHit.location === "legs" ? 25 : 50)
            : 0;
          if (isDirectTarget) baseDamage = Math.max(25, baseDamage);
        } else if (attackBehavior === "terrain-saw") {
          baseDamage = isDirectTarget ? 40 : 0;
        } else if (attackBehavior === "ricochet") {
          baseDamage = isDirectTarget ? Math.max(25, baseDamage) : 0;
        } else if (attackBehavior === "mine") {
          baseDamage = Math.min(baseDamage, 25);
        } else if (attackBehavior === "homing") {
          baseDamage = Math.min(baseDamage, 20);
        } else if (attackBehavior === "scatter") {
          baseDamage = isDirectTarget ? 20 : 0;
        } else if (attackBehavior === "machine-gun") {
          baseDamage = isDirectTarget ? specialForDamage(attackBehavior) : 0;
        } else if (attackBehavior === "blastwave") {
          baseDamage = 0;
        } else if (attackBehavior === "cluster" || attackBehavior === "cluster-bomblet") {
          baseDamage = Math.round(baseDamage * (2 / 3));
        }
        const damage = attackBehavior === "heavy-impact" ? Math.round(baseDamage * 1.5) : baseDamage;

        if (damage > 0) {
          const appliedDamage = Math.min(character.health, damage);
          character.health = Math.max(0, character.health - damage);
          CombatRules.recordDamage(attackOwner, character, appliedDamage);
          damageEvents.push({
            character, damage: appliedDamage, direct: isDirectTarget,
            location: isDirectTarget ? blast.directHit.location : "splash",
            source: blast.source
          });
          damagePopups.push({
            x: p.x, y: p.y + 0.9, damage: appliedDamage, direct: isDirectTarget,
            expires: performance.now() + 1100
          });
        }

        if (character.health > 0) {
        const blastwaveSpeed = Math.hypot(shotVelocity?.x || 0, shotVelocity?.y || 0);
        const blastwaveCenterHit = attackBehavior === "blastwave" && distance < 0.2;
        const blastwaveDirection = blastwaveCenterHit && blastwaveSpeed > 0.001
          ? { x: -(shotVelocity.x / blastwaveSpeed), y: -(shotVelocity.y / blastwaveSpeed) }
          : { x: dx / Math.max(0.1, distance), y: dy / Math.max(0.1, distance) };
        const knockback = attackBehavior === "blastwave"
          ? specialKnockback(distance, blastRadius, 11)
          : 4.5 * Math.max(0, 1 - distance / 3.3);
        const impactStrength = attackBehavior === "sniper" && !isDirectTarget ? 0
          : (attackBehavior === "blastwave" ? 15 : 11) * Math.max(0, 1 - distance / blastRadius);
        if (attackBehavior === "blastwave" && blastwaveCenterHit) {
          const dv = V(blastwaveDirection.x * 15, blastwaveDirection.y * 15 + 0.5);
          character.enterRagdoll(dv, null);
          if (character.rig) applyDirectionalImpulseToRig(character.rig, blastwaveDirection, 15);
          ragdollFocus.add(character);
        } else if (attackBehavior === "scatter" && isDirectTarget) {
          const speed = Math.max(0.001, Math.hypot(shotVelocity?.x || 0, shotVelocity?.y || 0));
          const impulse = V((shotVelocity?.x || 1) / speed * 4.2, (shotVelocity?.y || 0) / speed * 4.2 + 0.6);
          if (character.rig) applyBlastToRig(character.rig, blast.point, 3.2, 1.7);
          else character.applyImpulse(V(impulse.x * character.body.getMass(), impulse.y * character.body.getMass()));
        } else if (isDirectTarget || impactStrength > 3.5) {
          const length = Math.max(0.1, distance);
          const deltaV = attackBehavior === "blastwave" ? 15
            : attackBehavior === "ricochet" || attackBehavior === "terrain-saw" ? 16
            : isDirectTarget ? 12 : 11;
          const dv = V(
            dx / length * deltaV * Math.max(0.2, 1 - distance / blastRadius),
            dy / length * deltaV * Math.max(0.2, 1 - distance / blastRadius) + 0.5
          );
          character.enterRagdoll(dv, isDirectTarget ? blast.point : null);
          if (character.rig) {
            ragdollFocus.add(character);
            applyBlastToRig(character.rig, blast.point,
              isDirectTarget ? 11 : 10, blastRadius, null);
          }
        } else if (knockback > 0) {
          const mass = character.body.getMass();
          character.applyImpulse(V(dx / Math.max(0.1, distance) * knockback * mass,
            (dy / Math.max(0.1, distance) * knockback + 0.4) * mass));
        }
        }

        if (character.health <= 0) {
          character.eliminated = true;
          CombatRules.recordElimination(attackOwner, character);
          character.destroy();
        }
      }

      for (const hazard of hazards?.triggerWithin(blast.point, blastRadius) || []) {
        blasts.push({
          point: V(hazard.x, hazard.y), directHit: null,
          source: hazard.hazardType === "landmine" ? "landmine" : "barrel"
        });
      }
    }

    if (removedCells > 0) rebuildTerrain();
    if (wasShot && attackOwner?.team === 1) {
      const affectedEnemy = damageEvents.some(event =>
        event.character.team === 0 && event.damage > 0
      ) || [...ragdollFocus].some(character => character.team === 0);
      if (!affectedEnemy) {
        aiRecentMisses.push({ x: point.x, y: point.y, turnNumber });
        if (aiRecentMisses.length > 6) aiRecentMisses.shift();
      }
    }

    const damageSummary = damageEvents.map(event =>
      (event.character.team === 0 ? "Blue " : "Red ") + event.character.number +
      " -" + event.damage + (event.direct ? " direct " + event.location : " " + event.source)
    ).join(" · ");
    const eliminated = damageEvents.filter(event => event.character.health <= 0)
      .map(event => (event.character.team === 0 ? "Blue " : "Red ") + event.character.number + " eliminated");
    statusEl.textContent = (damageSummary || "No combatants damaged") +
      (eliminated.length ? " · " + eliminated.join(", ") : "") +
      " · crater " + removedCells + " cells";
    evaluateMatchOutcome();
    updateHud();

    shotRagdollFocus = [...ragdollFocus].filter(character => !character.eliminated);
    if (wasShot && projectileBurstQueue.length && !gameOver && launchNextBurstProjectile()) {
      shotRagdollFocus = [];
      turnSettleCharacters = null;
      updateHud();
      return;
    }
    if ((wasShot || shotRagdollFocus.length) && !gameOver) {
      turnSettleCharacters = shotRagdollFocus.length ? shotRagdollFocus.slice() : [];
      changeTurn();
      if (shotRagdollFocus.length) {
        cameraTransitionPhase = "ragdoll";
        cameraHoldUntil = Number.POSITIVE_INFINITY;
        statusEl.textContent = "Impact — following the ragdoll until it settles";
      } else {
        statusEl.textContent = "Shot resolved — advancing turn";
      }
    } else {
      shotRagdollFocus = [];
      turnSettleCharacters = null;
    }
  }

  function classifyHitLocation(character, fixture, point) {
    const data = fixture.getUserData() || {};
    if (data.location === "head" || data.location === "legs") return data.location;
    if (data.part !== "active-body") return "chest";
    // The active movement collider represents the torso and pelvis. Split its
    // lower portion into the leg hit region instead of calling every body hit
    // a chest shot.
    return point.y - character.body.getPosition().y < 0.48 ? "legs" : "chest";
  }

  function detectProjectileImpact() {
    if (!projectile || !projectilePrevious) return;
    const current = projectile.getPosition();
    if (projectileAttackBehavior === "homing" && !projectileHomingActivated &&
        projectile.getLinearVelocity().y <= 0) {
      const target = characters
        .filter(character => !character.eliminated && character !== projectileOwner && character.team !== projectileOwner?.team)
        .sort((a, b) => {
          const pa = a.body.getPosition(), pb = b.body.getPosition();
          return Math.hypot(pa.x - current.x, pa.y - current.y) - Math.hypot(pb.x - current.x, pb.y - current.y);
        })[0];
      if (target) {
        projectileHomingTarget = target;
        projectileHomingActivated = true;
        statusEl.textContent = "Homing Shot acquired " + target.displayName;
      }
    }
    if (projectileAttackBehavior === "homing" && projectileHomingActivated &&
        projectileHomingTarget && !projectileHomingTarget.eliminated) {
      const p = projectileHomingTarget.body.getPosition();
      const velocity = projectile.getLinearVelocity();
      const speed = Math.hypot(velocity.x, velocity.y);
      const desired = Math.atan2(p.y + 0.55 - current.y, p.x - current.x);
      const currentAngle = Math.atan2(velocity.y, velocity.x);
      let delta = Math.atan2(Math.sin(desired - currentAngle), Math.cos(desired - currentAngle));
      const maxTurn = 85 * Math.PI / 180 * FIXED_STEP;
      delta = Math.max(-maxTurn, Math.min(maxTurn, delta));
      const angle = currentAngle + delta;
      projectile.setLinearVelocity(V(Math.cos(angle) * speed, Math.sin(angle) * speed));
      projectileVelocity = { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed };
    }
    let hit = false;
    let fixtureHitFraction = Infinity;
    let fixtureHitTarget = null;
    let fixtureHitLocation = null;
    let fixtureHitHazardId = null;
    let fixtureHitNormal = null;

    // The active movement collider deliberately has no physical head body.
    // Test the rendered head position as a swept circle so headshots work
    // before and after a combatant transitions into the articulated ragdoll.
    let headHit = null;
    let upperBodyHit = null;
    for (const character of characters) {
      if (character.eliminated || character === projectileOwner) continue;
      if (character.rig) {
        const head = character.rig.head.getPosition();
        const fraction = CombatRules.segmentCircleFraction(
          projectilePrevious, current, head, 0.135 + 0.105
        );
        if (fraction !== null && (!headHit || fraction < headHit.fraction)) {
          headHit = { character, fraction };
        }
      } else {
        const pose = character.pose();
        if (!pose?.head) continue;
        const headFraction = CombatRules.segmentCircleFraction(
          projectilePrevious, current, pose.head, pose.headRadius + 0.105
        );
        if (headFraction !== null && (!headHit || headFraction < headHit.fraction)) {
          headHit = { character, fraction: headFraction };
        }

        // The compact active collider stops at y + 1.045, while the rendered
        // neck starts higher. Sweep a narrow capsule across that visible gap
        // so shots cannot pass through the stickman's upper chest/neck.
        const bodyPosition = character.body.getPosition();
        const neckFraction = CombatRules.segmentCapsuleFraction(
          projectilePrevious, current,
          { x: pose.torsoTop.x, y: bodyPosition.y + 1.045 },
          pose.neckTop,
          0.14
        );
        if (neckFraction !== null &&
            (!upperBodyHit || neckFraction < upperBodyHit.fraction)) {
          upperBodyHit = { character, fraction: neckFraction };
        }
      }
    }

    if (projectileAttackBehavior === "terrain-saw") {
      const dx = current.x - projectilePrevious.x, dy = current.y - projectilePrevious.y;
      const segment = Math.hypot(dx, dy);
      projectileDistanceTravelled += segment;
      const removed = terrainSystem.carveLine(
        projectilePrevious.x, projectilePrevious.y,
        current.x, current.y, 0.62, true
      );
      if (removed > 0) {
        sawTerrainDirty = true;
        const now = performance.now();
        if (now - sawLastTerrainRebuild >= 180) {
          rebuildTerrain();
          sawLastTerrainRebuild = now;
          sawTerrainDirty = false;
        }
      }
      // A terrain-saw is deliberately non-colliding with soil; it only ends
      // when the swept path finds a combatant or a hazard.
    }
    if (projectileAttackBehavior === "ricochet" && fixtureHitFraction === Infinity) {
      const dx = current.x - projectilePrevious.x, dy = current.y - projectilePrevious.y;
      const distance = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(distance / 0.025));
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const x = projectilePrevious.x + dx * t, y = projectilePrevious.y + dy * t;
        const cx = Math.floor(x / terrainSystem.cellSize), cy = Math.floor((y - terrainSystem.originY) / terrainSystem.cellSize);
        if (!terrainSystem.isSolid(cx, cy)) continue;
        const slope = terrainAngleAt(x);
        let nx = -Math.sin(slope), ny = Math.cos(slope);
        if (dx * nx + dy * ny > 0) { nx = -nx; ny = -ny; }
        hit = true; fixtureHitFraction = t; fixtureHitNormal = { x: nx, y: ny }; impactPoint = V(x, y);
        break;
      }
    }
    if (projectileAttackBehavior === "bunker-buster") {
      const dx = current.x - projectilePrevious.x, dy = current.y - projectilePrevious.y;
      const distance = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(distance / 0.035));
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const x = projectilePrevious.x + dx * t, y = projectilePrevious.y + dy * t;
        const cx = Math.floor(x / terrainSystem.cellSize), cy = Math.floor((y - terrainSystem.originY) / terrainSystem.cellSize);
        if (terrainSystem.isSolid(cx, cy)) {
          hit = true; fixtureHitFraction = t; fixtureHitNormal = { x: -dx / Math.max(0.001, distance), y: -dy / Math.max(0.001, distance) };
          impactPoint = V(x, y);
          break;
        }
      }
    }
    world.rayCast(projectilePrevious, current, (fixture, point, normal, fraction) => {
      if (fixture.getUserData()?.kind === "projectile") return -1;
      const body = fixture.getBody();
      const bodyKind = body.getUserData()?.kind;
      if (bodyKind === "terrain" && projectileAttackBehavior === "terrain-saw") return -1;
      if (bodyKind === "terrain" || bodyKind === "character" || bodyKind === "hazard") {
        let target = null;
        if (bodyKind === "character") {
          target = characters.find(character =>
            character.body === body || character.rig?.bodies.some(part => part === body));
          if (target && target === projectileOwner) return -1;
        }
        if (fraction < fixtureHitFraction) {
          fixtureHitFraction = fraction;
          fixtureHitTarget = target;
          fixtureHitLocation = target ? classifyHitLocation(target, fixture, point) : null;
          fixtureHitHazardId = bodyKind === "hazard" ? body.getUserData()?.hazardId : null;
          fixtureHitNormal = { x: normal.x, y: normal.y };
        }
        hit = true;
        return fraction;
      }
      return -1;
    });

    let characterHit = headHit
      ? { ...headHit, location: "head" }
      : null;
    if (upperBodyHit &&
        (!characterHit || upperBodyHit.fraction < characterHit.fraction)) {
      characterHit = { ...upperBodyHit, location: "chest" };
    }
    if (projectileAttackBehavior === "sniper") {
      let sniperBodyHit = null;
      for (const character of characters) {
        if (character.eliminated || character === projectileOwner) continue;
        const pose = character.rig ? ragdollStickmanPose(character) : character.pose();
        if (!pose) continue;
        const segments = CombatRules.sniperHitSegments(pose);
        for (const [from, to, location] of segments) {
          const fraction = CombatRules.segmentCapsuleFraction(
            projectilePrevious, current, from, to, 0.15
          );
          if (fraction !== null && (!sniperBodyHit || fraction < sniperBodyHit.fraction)) {
            sniperBodyHit = { character, fraction, location };
          }
        }
      }
      if (sniperBodyHit &&
          (!characterHit || sniperBodyHit.fraction < characterHit.fraction ||
           fixtureHitTarget === sniperBodyHit.character)) {
        characterHit = sniperBodyHit;
      }
    }

    const sniperFixtureMatchesCharacter = projectileAttackBehavior === "sniper" &&
      characterHit && fixtureHitTarget === characterHit.character;
    if (characterHit && (characterHit.fraction < fixtureHitFraction || sniperFixtureMatchesCharacter)) {
      const x = projectilePrevious.x + (current.x - projectilePrevious.x) * characterHit.fraction;
      const y = projectilePrevious.y + (current.y - projectilePrevious.y) * characterHit.fraction;
      impactPoint = V(x, y);
      projectileHit = {
        character: characterHit.character,
        location: characterHit.location
      };
      hit = true;
    } else if (hit) {
      const x = projectilePrevious.x + (current.x - projectilePrevious.x) * fixtureHitFraction;
      const y = projectilePrevious.y + (current.y - projectilePrevious.y) * fixtureHitFraction;
      impactPoint = V(x, y);
      projectileHit = fixtureHitTarget
        ? { character: fixtureHitTarget, location: fixtureHitLocation }
        : fixtureHitHazardId ? { hazardId: fixtureHitHazardId } : null;
    }

    if ((hit || pendingImpact) && projectileAttackBehavior === "bunker-buster" && !projectileHit &&
        !fixtureHitTarget && !fixtureHitHazardId && projectilePenetrationRemaining > 0) {
      const velocity = projectile.getLinearVelocity();
      const speed = Math.max(0.001, Math.hypot(velocity.x, velocity.y));
      const dx = velocity.x / speed, dy = velocity.y / speed;
      const entry = impactPoint || current;
      const cut = projectilePenetrationRemaining;
      const samples = Math.max(1, Math.ceil(cut / 0.12));
      for (let step = 0; step <= samples; step++) {
        const distance = cut * step / samples;
        terrainSystem.carveCircle(entry.x + dx * distance, entry.y + dy * distance, 0.48, true);
      }
      rebuildTerrain();
      const next = V(entry.x + dx * (cut + 0.38), entry.y + dy * (cut + 0.38));
      projectile.setPosition(next);
      projectile.setLinearVelocity(velocity);
      projectilePrevious = V(next.x, next.y);
      projectilePenetrationRemaining -= cut;
      impactPoint = null;
      pendingImpact = false;
      return;
    }

    if ((hit || pendingImpact) && projectileBouncesRemaining > 0 &&
        !projectileHit && !fixtureHitTarget && !fixtureHitHazardId) {
      const velocity = projectile.getLinearVelocity();
      // The physics contact listener can fire just before the swept ray finds
      // the terrain face. A ground-normal fallback prevents a missed bounce
      // from turning the Buzzsaw into an ordinary exploding projectile.
      const normal = fixtureHitNormal || { x: 0, y: 1 };
      const dot = velocity.x * normal.x + velocity.y * normal.y;
      const reflected = V(
        (velocity.x - 2 * dot * normal.x) * 0.82,
        (velocity.y - 2 * dot * normal.y) * 0.82
      );
      const bouncePoint = impactPoint || current;
      const safePosition = V(bouncePoint.x + normal.x * 0.24, bouncePoint.y + normal.y * 0.24);
      projectile.setPosition(safePosition);
      projectile.setLinearVelocity(reflected);
      projectilePrevious = V(safePosition.x, safePosition.y);
      projectileVelocity = { x: reflected.x, y: reflected.y };
      projectileBouncesRemaining--;
      impactPoint = null;
      pendingImpact = false;
      hit = false;
      statusEl.textContent = projectileAttackBehavior === "cluster-bomblet"
        ? "Cluster bomblet bounced off terrain"
        : "Buzzsaw ricochet — bounced off terrain";
      return;
    }
    if (hit) {
      pendingImpact = true;
      return;
    }

    if (current.x < 0 || current.x > WORLD_WIDTH || current.y < -TERRAIN_DEPTH) {
      impactPoint = V(
        Math.max(0, Math.min(WORLD_WIDTH, current.x)),
        Math.max(-TERRAIN_DEPTH, current.y)
      );
      pendingImpact = true;
      return;
    }

    projectilePrevious = V(current.x, current.y);
  }

  function checkBoundaries() {
    for (const character of characters) {
      if (character.eliminated) continue;
      const p = character.body.getPosition();
      if (p.x < 0 || p.x > WORLD_WIDTH || p.y < -TERRAIN_DEPTH) {
        character.eliminated = true;
        character.destroy();
        statusEl.textContent = (character.team === 0 ? "Blue" : "Red") + " character crossed a lethal boundary";
      }
    }
    evaluateMatchOutcome();
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvasWidth = Math.max(1, rect.width);
    canvasHeight = Math.max(1, rect.height);
    canvas.width = Math.round(canvasWidth * pixelRatio);
    canvas.height = Math.round(canvasHeight * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    fitButtonLabels(document.querySelector?.(".action-buttons"));
    fitButtonLabels(document.querySelector?.(".draft-actions"));
  }

  function baseCameraScale() {
    return Math.min(canvasWidth / 22, canvasHeight / 12);
  }

  function fullMapCamera() {
    const scale = Math.min(canvasWidth / WORLD_WIDTH, canvasHeight / (WORLD_HEIGHT + TERRAIN_DEPTH));
    return {
      x: WORLD_WIDTH / 2,
      y: (WORLD_HEIGHT - TERRAIN_DEPTH) / 2,
      zoom: scale / baseCameraScale()
    };
  }

  function activeCameraTarget() {
    const character = activeCharacter();
    if (!character) return fullMapCamera();
    const position = character.body.getPosition();
    const scale = baseCameraScale();
    const horizontalBias = character.team === 0 ? 0.30 : -0.30;
    return {
      x: position.x + horizontalBias * canvasWidth / scale,
      y: position.y + 1.15,
      zoom: 1
    };
  }

  function clampCamera(target, zoom = cameraZoom) {
    const scale = baseCameraScale() * zoom;
    const halfWidth = canvasWidth / (2 * scale);
    const halfHeight = canvasHeight / (2 * scale);
    const minX = Math.min(halfWidth, WORLD_WIDTH / 2);
    const maxX = Math.max(WORLD_WIDTH - halfWidth, WORLD_WIDTH / 2);
    const minY = Math.min(-TERRAIN_DEPTH + halfHeight, (WORLD_HEIGHT - TERRAIN_DEPTH) / 2);
    const maxY = Math.max(WORLD_HEIGHT - halfHeight, (WORLD_HEIGHT - TERRAIN_DEPTH) / 2);
    return {
      x: Math.max(minX, Math.min(maxX, target.x)),
      y: Math.max(minY, Math.min(maxY, target.y))
    };
  }

  function clampShotCamera(target, zoom = cameraZoom) {
    const scale = baseCameraScale() * zoom;
    const halfWidth = canvasWidth / (2 * scale);
    const halfHeight = canvasHeight / (2 * scale);
    const minX = Math.min(halfWidth, WORLD_WIDTH / 2);
    const maxX = Math.max(WORLD_WIDTH - halfWidth, WORLD_WIDTH / 2);
    const minY = Math.min(-TERRAIN_DEPTH + halfHeight, (WORLD_HEIGHT - TERRAIN_DEPTH) / 2);
    // Shots may travel above the playable terrain. Keep horizontal and lower
    // world limits, but deliberately remove the upper camera boundary.
    return {
      x: Math.max(minX, Math.min(maxX, target.x)),
      y: Math.max(minY, target.y)
    };
  }

  function activeCameraTarget(zoom = 1) {
    const character = activeCharacter();
    if (!character) return fullMapCamera();
    const position = character.body.getPosition();
    const target = {
      // Keep the controlled character centered instead of biasing the view
      // toward the side they are facing. The smoothed camera update below
      // provides a little follow-through without letting the player drift off-screen.
      x: position.x,
      y: position.y + 0.35
    };
    return { ...clampCamera(target, zoom), zoom };
  }

  function frameActiveCharacter(animate = true) {
    cameraUserControlled = false;
    const target = activeCameraTarget(1);
    cameraTransitionPhase = null;
    cameraTransitionFrom = cameraTransitionOverview = cameraTransitionTarget = null;
    cameraTargetX = target.x;
    cameraTargetY = target.y;
    cameraTargetZoom = target.zoom;
    if (!animate) {
      cameraX = target.x;
      cameraY = target.y;
      cameraZoom = target.zoom;
    }
  }
  function worldToScreen(x, y, scale, offsetX) {
    return { x: offsetX + x * scale, y: canvasHeight * 0.5 - (y - cameraY) * scale };
  }

  function drawTerrain(scale, offsetX) {
    terrainSystem.draw(ctx, (x, y) => worldToScreen(x, y, scale, offsetX));
  }

  function drawStickmanPose(character, pose, scale, offsetX) {
    const point = value => worldToScreen(value.x, value.y, scale, offsetX);
    const stroke = (from, to, width = 0.042) => {
      const a = point(from), b = point(to);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.lineWidth = Math.max(2.5, scale * width);
      ctx.lineCap = "round"; ctx.stroke();
    };
    const jointDot = value => {
      const p = point(value);
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, scale * 0.027), 0, Math.PI * 2);
      ctx.fillStyle = "#17232b"; ctx.fill();
    };
    const radius = pose.headRadius;
    const headBottom = { x: pose.head.x, y: pose.head.y - radius };
    const head = point(pose.head);
    ctx.save();
    ctx.strokeStyle = "#17232b";
    stroke(headBottom, pose.neckTop, 0.052);
    stroke(pose.neckTop, pose.torsoTop, 0.052);
    stroke(pose.torsoTop, pose.hips, 0.052);
    // Both modes use this exact connected stickman renderer.
    stroke(pose.torsoTop, pose.leftElbow);
    stroke(pose.leftElbow, pose.leftHand);
    stroke(pose.torsoTop, pose.rightElbow);
    stroke(pose.rightElbow, pose.rightHand);
    stroke(pose.hips, pose.leftKnee);
    stroke(pose.leftKnee, pose.leftFoot);
    stroke(pose.hips, pose.rightKnee);
    stroke(pose.rightKnee, pose.rightFoot);
    [pose.leftElbow, pose.rightElbow, pose.leftKnee, pose.rightKnee].forEach(jointDot);
    ctx.beginPath(); ctx.arc(head.x, head.y, radius * scale, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.strokeStyle = "#17232b"; ctx.lineWidth = Math.max(2, scale * 0.035); ctx.stroke();
    ctx.restore();

    const barWidth = scale * 0.72, barHeight = Math.max(3, scale * 0.055);
    const barPoint = worldToScreen(pose.head.x, pose.healthBarY, scale, offsetX);
    const barY = barPoint.y;
    ctx.fillStyle = "#17232b";
    ctx.fillRect(head.x - barWidth / 2, barY, barWidth, barHeight);
    ctx.fillStyle = character.team === 0 ? "#58a8ff" : "#ff7770";
    ctx.fillRect(head.x - barWidth / 2, barY,
      barWidth * Math.max(0, character.health / character.maxHealth), barHeight);
  }

  function ragdollStickmanPose(character) {
    const rig = character.rig;
    const joint = name => {
      const p = rig.jointMap[name].getAnchorA();
      return { x: p.x, y: p.y };
    };
    const head = rig.head.getPosition();
    const headRadius = 0.135;
    const headBottom = { x: head.x, y: head.y - headRadius };
    const hipsLeft = joint("leftHip"), hipsRight = joint("rightHip");
    const hips = { x: (hipsLeft.x + hipsRight.x) / 2, y: (hipsLeft.y + hipsRight.y) / 2 };
    const torsoTop = {
      x: headBottom.x + (hips.x - headBottom.x) * 0.36,
      y: headBottom.y + (hips.y - headBottom.y) * 0.36
    };
    const neckTop = {
      x: headBottom.x + (torsoTop.x - headBottom.x) * 0.45,
      y: headBottom.y + (torsoTop.y - headBottom.y) * 0.45
    };
    const leftHand = rig.byName["left-lower-arm"].body.getWorldPoint(V(0, -0.17));
    const rightHand = rig.byName["right-lower-arm"].body.getWorldPoint(V(0, -0.17));
    const leftFoot = rig.byName["left-foot"].body.getWorldPoint(V(0.12, 0));
    const rightFoot = rig.byName["right-foot"].body.getWorldPoint(V(0.12, 0));
    const highestPiece = Math.max(...rig.pieces.map(piece => {
      const p = piece.body.getPosition();
      return p.y + (piece.circle ? piece.halfWidth : piece.halfHeight);
    }));
    return {
      head, headRadius, neckTop, torsoTop, hips,
      leftElbow: joint("leftElbow"), rightElbow: joint("rightElbow"),
      leftKnee: joint("leftKnee"), rightKnee: joint("rightKnee"),
      leftHand: { x: leftHand.x, y: leftHand.y },
      rightHand: { x: rightHand.x, y: rightHand.y },
      leftFoot: { x: leftFoot.x, y: leftFoot.y },
      rightFoot: { x: rightFoot.x, y: rightFoot.y },
      healthBarY: highestPiece + 0.28
    };
  }

  function drawCharacter(character, scale, offsetX) {
    if (character.mode !== "active" && !character.rig) return;
    const isActive = character === activeCharacter() && canAct(character);
    const pose = character.mode === "active"
      ? { ...character.pose(), healthBarY: character.pose().head.y + 0.23 }
      : ragdollStickmanPose(character);
    if (isActive) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 310);
      ctx.save();
      ctx.shadowColor = "rgba(255,255,255," + (0.72 + pulse * 0.28) + ")";
      ctx.shadowBlur = 9 + pulse * 15;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255," + (0.28 + pulse * 0.3) + ")";
      ctx.lineWidth = Math.max(5, scale * 0.16);
      const point = value => worldToScreen(value.x, value.y, scale, offsetX);
      const links = [
        [pose.head, pose.neckTop], [pose.neckTop, pose.torsoTop],
        [pose.torsoTop, pose.hips], [pose.torsoTop, pose.leftElbow],
        [pose.leftElbow, pose.leftHand], [pose.torsoTop, pose.rightElbow],
        [pose.rightElbow, pose.rightHand], [pose.hips, pose.leftKnee],
        [pose.leftKnee, pose.leftFoot], [pose.hips, pose.rightKnee],
        [pose.rightKnee, pose.rightFoot]
      ];
      for (const [from, to] of links) {
        const a = point(from), b = point(to);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      const head = point(pose.head);
      ctx.beginPath(); ctx.arc(head.x, head.y, pose.headRadius * scale + 2, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    drawStickmanPose(character, pose, scale, offsetX);
  }
  function drawActiveMarker(scale, offsetX) {
    const character = activeCharacter();
    if (!character || character.eliminated || !canAct(character)) return;
    const pose = character.mode === "active" ? character.pose() : ragdollStickmanPose(character);
    const head = worldToScreen(pose.head.x, pose.head.y + 0.52, scale, offsetX);
    if (head.x < 10 || head.x > canvasWidth - 10 || head.y < 36 || head.y > canvasHeight - 10) return;
    const color = character.team === 0 ? "#58a8ff" : "#ff7770";
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "800 11px system-ui";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#14232d";
    ctx.fillStyle = color;
    const label = (character.team === 0 ? "BLUE " : "RED ") + character.number + " · YOUR TURN";
    ctx.strokeText(label, head.x, head.y - 7);
    ctx.fillText(label, head.x, head.y - 7);
    ctx.restore();
  }

  function muzzleFromPose(pose, angle) {
    const right = pose.rightHand;
    const left = pose.leftHand;
    const hand = Math.cos(angle) >= 0
      ? (right.x >= left.x ? right : left)
      : (right.x <= left.x ? right : left);
    return {
      x: hand.x + Math.cos(angle) * 0.08,
      y: hand.y + Math.sin(angle) * 0.08
    };
  }

  function drawAim(scale, offsetX) {
    const character = activeCharacter();
    if (!character || !canAct(character) || projectile || pendingTurnChange ||
        activeAction === "attack" || activeAction === "move" || character.eliminated) return;
    const pose = character.mode === "active" ? character.pose() : ragdollStickmanPose(character);
    if (!pose || !pose.torsoTop) return;
    const angle = Number(angleInput.value) * Math.PI / 180;
    const power = Number(powerInput.value) / 100;
    // Derive the arrow origin from the exact pose drawn on this frame.
    const muzzle = muzzleFromPose(pose, angle);
    const actorScreen = worldToScreen(pose.head.x, pose.head.y, scale, offsetX);
    if (actorScreen.x < -80 || actorScreen.x > canvasWidth + 80 ||
        actorScreen.y < -80 || actorScreen.y > canvasHeight + 80) return;
    const start = worldToScreen(muzzle.x, muzzle.y, scale, offsetX);
    const length = scale * (0.42 + power * 1.05);
    const endX = start.x + Math.cos(angle) * length;
    const endY = start.y - Math.sin(angle) * length;
    const headLength = Math.max(7, scale * 0.16);
    const headAngle = Math.atan2(endY - start.y, endX - start.x);
    ctx.save();
    ctx.strokeStyle = "#fff0bd";
    ctx.fillStyle = "#fff0bd";
    ctx.lineWidth = Math.max(2.5, scale * 0.055);
    ctx.lineCap = "round";
    ctx.shadowColor = "#17232b88";
    ctx.shadowBlur = 4;
    ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(endX, endY); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - Math.cos(headAngle - 0.48) * headLength, endY - Math.sin(headAngle - 0.48) * headLength);
    ctx.lineTo(endX - Math.cos(headAngle + 0.48) * headLength, endY - Math.sin(headAngle + 0.48) * headLength);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawExplosions(scale, offsetX) {
    const now = performance.now();
    explosionEffects = explosionEffects.filter(effect => now - effect.started < effect.duration);
    for (const effect of explosionEffects) {
      const progress = Math.max(0, (now - effect.started) / effect.duration);
      const fade = 1 - progress;
      const center = worldToScreen(effect.x, effect.y, scale, offsetX);
      const radius = effect.radius * scale;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const fireRadius = radius * (0.12 + progress * 0.88);
      const fire = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, fireRadius);
      fire.addColorStop(0, "rgba(255,255,225," + (0.95 * fade) + ")");
      fire.addColorStop(0.22, "rgba(255,214,112," + (0.88 * fade) + ")");
      fire.addColorStop(0.58, "rgba(255,104,30," + (0.36 * fade) + ")");
      fire.addColorStop(1, "rgba(255,62,24,0)");
      ctx.fillStyle = fire;
      ctx.beginPath();
      ctx.arc(center.x, center.y, fireRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = fade * 0.7;
      ctx.strokeStyle = "#fff0bd";
      ctx.lineWidth = Math.max(1.5, scale * 0.055);
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius * (0.16 + progress * 0.84), 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = Math.max(0, (progress - 0.12) * 0.42);
      for (let puff = 0; puff < 5; puff++) {
        const angle = puff / 5 * Math.PI * 2;
        const drift = radius * progress * 0.34;
        const px = center.x + Math.cos(angle) * drift;
        const py = center.y + Math.sin(angle) * drift - progress * radius * 0.12;
        ctx.fillStyle = "#59615f";
        ctx.beginPath();
        ctx.arc(px, py, radius * (0.08 + progress * 0.12), 0, Math.PI * 2);
        ctx.fill();
      }

      for (const particle of effect.particles) {
        const time = progress * effect.duration / 1000;
        const distance = particle.speed * time;
        const point = worldToScreen(
          effect.x + Math.cos(particle.angle) * distance,
          effect.y + Math.sin(particle.angle) * distance - 2.2 * time * time,
          scale, offsetX
        );
        ctx.globalAlpha = Math.max(0, fade * 1.25);
        ctx.fillStyle = progress < 0.48 ? "#ffcf75" : "#6d6255";
        ctx.beginPath();
        ctx.arc(point.x, point.y, Math.max(1.2, particle.size * scale * fade), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function tickScatterPellets() {
    if (!scatterPellets.length) return;
    for (let index = scatterPellets.length - 1; index >= 0; index--) {
      const pellet = scatterPellets[index], current = pellet.body.getPosition();
      let hitTarget = null, hitFraction = Infinity, hitHazard = null, terrainHit = false;
      if (pellet.impactAt) {
        if (performance.now() < pellet.impactAt) continue;
        hitTarget = pellet.impactTarget;
        terrainHit = pellet.impactTerrain;
        hitHazard = pellet.impactHazard;
      } else {
      world.rayCast(pellet.previous, current, (fixture, point, normal, fraction) => {
        const body = fixture.getBody(), kind = body.getUserData()?.kind;
        if (kind === "terrain") { terrainHit = true; hitFraction = fraction; return fraction; }
        if (kind === "character") {
          const target = characters.find(c => c.body === body || c.rig?.bodies.includes(body));
          if (target && target !== pellet.owner && fraction < hitFraction) {
            hitTarget = target; hitFraction = fraction;
          }
          return -1;
        }
        if (kind === "hazard") { hitHazard = body.getUserData()?.hazardId; hitFraction = fraction; return fraction; }
        return -1;
      });
      if (!hitTarget && !terrainHit && !hitHazard) {
        for (const target of characters) {
          if (target.eliminated || target === pellet.owner) continue;
          const center = target.body.getPosition();
          const fraction = CombatRules.segmentCapsuleFraction(
            pellet.previous, current,
            { x: center.x, y: center.y - 0.48 },
            { x: center.x, y: center.y + 0.98 },
            pellet.style === "machine-gun" ? 0.48 : 0.42
          );
          if (fraction !== null && fraction < hitFraction) { hitTarget = target; hitFraction = fraction; }
        }
      }
      }
      if (hitTarget || terrainHit || hitHazard || current.x < 0 || current.x > WORLD_WIDTH || current.y < -TERRAIN_DEPTH) {
        if (pellet.style === "scatter" && !pellet.impactAt) {
          pellet.impactAt = performance.now() + 110;
          pellet.impactPoint = V(current.x, current.y);
          pellet.impactTarget = hitTarget;
          pellet.impactTerrain = terrainHit;
          pellet.impactHazard = hitHazard;
          pellet.body.setLinearVelocity(V(0, 0));
          pellet.previous = V(current.x, current.y);
          continue;
        }
        if (pellet.style === "scatter" && pellet.impactAt && performance.now() < pellet.impactAt) continue;
        if (pellet.style === "scatter" && pellet.impactAt) {
          hitTarget = pellet.impactTarget;
          terrainHit = pellet.impactTerrain;
          hitHazard = pellet.impactHazard;
        }
        if (pellet.style === "scatter") {
          const radius = 2.35;
          explosionEffects.push({
            x: current.x, y: current.y, started: performance.now(), duration: 420, radius,
            particles: Array.from({ length: 9 }, () => ({
              angle: Math.random() * Math.PI * 2, speed: 1.5 + Math.random() * 2.5,
              size: 0.035 + Math.random() * 0.055
            }))
          });
          const removed = terrainSystem.carveCircle(current.x, current.y, 0.48, true);
          if (removed) rebuildTerrain();
          if (hitTarget && !hitTarget.eliminated) {
            applySpecialDamage(pellet.owner, hitTarget, 24, "scatter");
          }
          for (const target of characters) {
            if (target.eliminated) continue;
            const p = target.body.getPosition();
            const distance = Math.hypot(p.x - current.x, p.y - current.y);
            if (distance > radius) continue;
            const falloff = Math.max(0, 1 - distance / radius);
            const damage = Math.max(0, Math.round(34 * 0.9 * falloff));
            if (damage > 0) {
              applySpecialDamage(pellet.owner, target, damage, "scatter");
              if (falloff > 0.12) {
                const strength = 15 * falloff;
                const impulse = V(
                  (p.x - current.x) / Math.max(0.1, distance) * strength,
                  (p.y - current.y) / Math.max(0.1, distance) * strength + 2.2
                );
                target.enterRagdoll(impulse, null);
                if (target.rig) applyBlastToRig(target.rig, current, strength, radius);
                if (!shotRagdollFocus.includes(target)) shotRagdollFocus.push(target);
              }
            }
          }
        } else if (hitTarget && !hitTarget.eliminated) {
          if (pellet.style === "machine-gun") {
            const applied = applySpecialDamage(pellet.owner, hitTarget, pellet.damage || 10, "machine-gun");
            if (applied > 0 && !hitTarget.eliminated) machineGunDamageByTarget.set(hitTarget, (machineGunDamageByTarget.get(hitTarget) || 0) + applied);
          } else {
            const previousDamage = shotgunDamageByTarget.get(hitTarget) || 0;
            const damage = Math.min(pellet.damage || 2, Math.max(0, 50 - previousDamage));
            if (damage > 0) {
              applySpecialDamage(pellet.owner, hitTarget, damage, "shotgun");
              shotgunDamageByTarget.set(hitTarget, previousDamage + damage);
              shotgunPelletHits.set(hitTarget, (shotgunPelletHits.get(hitTarget) || 0) + 1);
              if (!shotgunKnockbackApplied.has(hitTarget) && !hitTarget.eliminated) {
                shotgunKnockbackApplied.add(hitTarget);
                const strength = 10;
                hitTarget.enterRagdoll(V(
                  shotgunDirection.x * strength,
                  shotgunDirection.y * strength + 3
                ), V(current.x, current.y));
                if (hitTarget.rig) applyBlastToRig(hitTarget.rig, V(current.x, current.y), 9, 1.9);
                if (!shotRagdollFocus.includes(hitTarget)) shotRagdollFocus.push(hitTarget);
              }
            }
          }
        }
        if (hitHazard && pellet.style !== "shotgun") {
          const triggered = hazards?.trigger(hitHazard);
          if (triggered?.hazardType === "landmine") pendingMineBlast = { x: triggered.x, y: triggered.y };
        }
        if (pellet.style === "scatter") {
          scatterCameraPoints.push({ x: current.x, y: current.y });
        }
        world.destroyBody(pellet.body);
        if (machineGunCameraTarget === pellet.body) {
          const remaining = scatterPellets.filter(item => item !== pellet);
          machineGunCameraTarget = remaining.length ? remaining[Math.floor(remaining.length / 2)].body : null;
        }
        scatterPellets.splice(index, 1);
      } else {
        pellet.previous = V(current.x, current.y);
      }
    }
    if (!scatterPellets.length) {
      const completedVolleyStyle = scatterVolleyStyle;
      scatterVolleyStyle = null;
      shotgunKnockbackApplied.clear();
      for (const [target, damage] of machineGunDamageByTarget) {
        if (!target.eliminated && damage > 0) {
          const strength = Math.min(6.5, 3.5 + damage * 0.06);
          target.enterRagdoll(V(machineGunDirection.x * strength, machineGunDirection.y * strength + 1.8), null);
          if (!shotRagdollFocus.includes(target)) shotRagdollFocus.push(target);
        }
      }
      machineGunDamageByTarget.clear();
      shotRagdollFocus = shotRagdollFocus.filter(target => !target.eliminated);
      turnSettleCharacters = shotRagdollFocus.slice();
      if (shotRagdollFocus.length) {
        turnCameraHoldUntil = Math.max(turnCameraHoldUntil, performance.now() + 1600);
        cameraHoldUntil = Number.POSITIVE_INFINITY;
      }
      machineGunCameraTarget = null;
      machineGunCameraMode = null;
      shotgunDamageByTarget.clear();
      shotgunPelletHits.clear();
      shotRagdollFocus = shotRagdollFocus.filter(target => !target.eliminated);
      turnSettleCharacters = shotRagdollFocus.slice();
      if (shotRagdollFocus.length) {
        const impactHold = completedVolleyStyle === "shotgun" ? 600 : 1600;
        turnCameraHoldUntil = Math.max(turnCameraHoldUntil, performance.now() + impactHold);
        cameraHoldUntil = Number.POSITIVE_INFINITY;
      }
      turnSettleHoldDuration = completedVolleyStyle === "shotgun" ? 0 : 1000;
      evaluateMatchOutcome();
      updateHud();
      if (!gameOver) changeTurn();
    }
  }

  function tickClusterBombs() {
    if (!clusterBombs.length) return;
    const now = performance.now();
    turnCameraHoldUntil = now + 1000;
    cameraHoldUntil = Math.max(cameraHoldUntil, turnCameraHoldUntil);
    let terrainChanged = false;
    for (let index = clusterBombs.length - 1; index >= 0; index--) {
      const bomb = clusterBombs[index];
      const position = bomb.body.getPosition();
      const previous = bomb.previous || position;
      const dx = position.x - previous.x, dy = position.y - previous.y;
      const travel = Math.hypot(dx, dy);
      const samples = Math.max(1, Math.ceil(travel / 0.045));
      let terrainContact = false;
      const contactedHazards = [];
      for (let sample = 0; sample <= samples && !terrainContact && !contactedHazards.length; sample++) {
        const t = sample / samples;
        const x = previous.x + dx * t, y = previous.y + dy * t;
        // Sweep the full bomblet path for barrels and mines as well as terrain.
        // A fast bomblet can cross a small hazard between physics frames.
        contactedHazards.push(...(hazards?.triggerWithin({ x, y }, 0.14) || []));
        const column = Math.floor(x / terrainSystem.cellSize);
        const row = Math.floor((y - terrainSystem.originY) / terrainSystem.cellSize);
        const radiusCells = Math.ceil(0.14 / terrainSystem.cellSize);
        for (let oy = -radiusCells; oy <= radiusCells && !terrainContact; oy++) {
          for (let ox = -radiusCells; ox <= radiusCells; ox++) {
            if (ox * ox + oy * oy > radiusCells * radiusCells) continue;
            if (terrainSystem.isSolid(column + ox, row + oy)) {
              terrainContact = true;
              break;
            }
          }
        }
      }
      let characterContact = false;
      for (const target of characters) {
        if (target.eliminated || target === bomb.owner) continue;
        const p = target.body.getPosition();
        if (Math.hypot(p.x - position.x, p.y - position.y) <= 0.52) {
          characterContact = true;
          break;
        }
      }
      if (contactedHazards.length) {
        pendingHazardBlasts.push(...contactedHazards);
        pendingImpact = true;
        bomb.detonate = true;
      } else if (characterContact) {
        bomb.detonate = true;
      } else if (terrainContact && now >= (bomb.nextTerrainBounceAt || 0)) {
        bomb.bounces = (bomb.bounces || 0) + 1;
        bomb.nextTerrainBounceAt = now + 260;
        const bounceLimit = WeaponSystem.specialFor("quarry")?.bounceCount || 3;
        if (bomb.bounces >= bounceLimit) bomb.detonate = true;
      }
      bomb.previous = V(position.x, position.y);
      if (now < bomb.expiresAt && !bomb.detonate) continue;
      world.destroyBody(bomb.body);
      clusterBombs.splice(index, 1);
      clusterCameraHoldUntil = now + 1000;
      turnCameraHoldUntil = Math.max(turnCameraHoldUntil, clusterCameraHoldUntil);
      cameraHoldUntil = Math.max(cameraHoldUntil, clusterCameraHoldUntil);
      explosionEffects.push({
        x: position.x, y: position.y, started: now, duration: 720, radius: 2.45, clusterBomblet: true,
        particles: Array.from({ length: 12 }, () => ({
          angle: Math.random() * Math.PI * 2, speed: 1.8 + Math.random() * 2.8,
          size: 0.045 + Math.random() * 0.06
        }))
      });
      const blastRadius = 2.7;
      terrainChanged = terrainSystem.carveCircle(position.x, position.y, 0.82, true) > 0 || terrainChanged;
      for (const target of characters) {
        if (target.eliminated) continue;
        const p = target.body.getPosition();
        const dx = p.x - position.x, dy = p.y - position.y;
        const distance = Math.hypot(dx, dy);
        if (distance > blastRadius) continue;
        const falloff = Math.max(0, 1 - distance / blastRadius);
        const damage = Math.max(0, Math.round(34 * falloff));
        if (damage > 0) {
          const applied = Math.min(target.health, damage);
          target.health -= applied;
          CombatRules.recordDamage(bomb.owner, target, applied);
          damagePopups.push({
            x: p.x + (Math.random() - 0.5) * 0.5,
            y: p.y + 0.9 + Math.random() * 0.35,
            damage: applied, direct: false, expires: now + 1100
          });
          if (target.health <= 0) {
            target.eliminated = true;
            CombatRules.recordElimination(bomb.owner, target);
            target.destroy();
            continue;
          }
        }
        const strength = 11.5 * falloff;
        if (strength > 0.5) {
          const impulse = V(
            dx / Math.max(0.1, distance) * strength,
            dy / Math.max(0.1, distance) * strength + 2.2
          );
          target.enterRagdoll(impulse, null);
          if (target.rig) applyBlastToRig(target.rig, position, strength, blastRadius);
        }
      }
    }
    if (terrainChanged) rebuildTerrain();
    if (!gameOver && clusterBombs.length === 0) {
      evaluateMatchOutcome();
      updateHud();
    }
  }

  function drawScatterPellets(scale, offsetX) {
    for (const pellet of scatterPellets) {
      const p = pellet.body.getPosition(), v = pellet.body.getLinearVelocity();
      const screen = worldToScreen(p.x, p.y, scale, offsetX);
      ctx.save(); ctx.fillStyle = "#fff1bd"; ctx.strokeStyle = "#27313a"; ctx.lineWidth = 1.2;
      if (pellet.style === "shotgun") {
        ctx.beginPath(); ctx.arc(screen.x, screen.y, Math.max(1.8, scale * 0.035), 0, Math.PI * 2); ctx.fill();
      } else if (pellet.style === "machine-gun") {
        const angle = Math.atan2(-v.y, v.x);
        ctx.translate(screen.x, screen.y); ctx.rotate(angle);
        ctx.strokeStyle = "#e8fbff"; ctx.lineWidth = 2.1;
        ctx.beginPath(); ctx.moveTo(-Math.max(12, scale * 0.25), 0); ctx.lineTo(2, 0); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(screen.x, screen.y, Math.max(2.5, scale * 0.075), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawClusterBombs(scale, offsetX) {
    for (const bomb of clusterBombs) {
      const p = bomb.body.getPosition();
      const v = bomb.body.getLinearVelocity();
      const screen = worldToScreen(p.x, p.y, scale, offsetX);
      ctx.save();
      ctx.translate(screen.x, screen.y);
      ctx.rotate(Math.atan2(v.y, v.x));
      ctx.fillStyle = "#28323a"; ctx.strokeStyle = "#f3d27a"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(0, 0, Math.max(4, scale * 0.14), Math.max(3, scale * 0.09), 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawSpecialEffects(scale, offsetX) {
    const now = performance.now();
    activeSpecialEffects = activeSpecialEffects.filter(effect => now - effect.started < effect.duration);
    for (const effect of activeSpecialEffects) {
      const progress = Math.max(0, Math.min(1, (now - effect.started) / effect.duration));
      const fade = 1 - progress, center = worldToScreen(effect.x, effect.y, scale, offsetX);
      ctx.save(); ctx.globalAlpha = fade;
      if (effect.type === "machine-gun-burst") {
        ctx.translate(center.x, center.y); ctx.rotate(-effect.angle);
        for (let tracer = 0; tracer < 5; tracer++) {
          const progressOffset = (progress * 1.5 + tracer * 0.13) % 1;
          const length = scale * (0.7 + progressOffset * 2.2);
          ctx.globalAlpha = fade * (1 - progressOffset * 0.55);
          ctx.strokeStyle = tracer % 2 ? "#fff1bd" : "#d8f5ff"; ctx.lineWidth = Math.max(2, scale * 0.035);
          ctx.beginPath(); ctx.moveTo(-length - tracer * scale * 0.12, (tracer - 2) * scale * 0.045); ctx.lineTo(2, (tracer - 2) * scale * 0.045); ctx.stroke();
        }
      } else if (effect.type === "shockwave") {
        for (let ring = 0; ring < 3; ring++) {
          const radius = (0.35 + progress * 4.7 + ring * 0.28) * scale;
          ctx.strokeStyle = ring % 2 ? "#8bdcff" : "#d4f5ff"; ctx.lineWidth = Math.max(2, 4 * fade);
          ctx.beginPath(); ctx.ellipse(center.x, center.y, radius, radius * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
        }
      } else if (effect.type === "fortify") {
        const radius = (0.55 + progress * 0.5) * scale;
        ctx.strokeStyle = "#8de7ff"; ctx.lineWidth = Math.max(2, 4 * fade);
        ctx.beginPath(); ctx.arc(center.x, center.y, radius, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(center.x, center.y, radius * 0.68, 0, Math.PI * 2); ctx.stroke();
      } else if (effect.type === "flamethrower") {
        const half = effect.coneDegrees * Math.PI / 360;
        ctx.translate(center.x, center.y); ctx.rotate(-effect.angle);
        const length = effect.range * scale;
        for (let tongue = 0; tongue < 9; tongue++) {
          const lane = tongue / 8 - 0.5;
          const drift = Math.sin(progress * 18 + tongue * 2.1) * scale * 0.10;
          const reach = length * (0.72 + 0.28 * Math.sin(progress * 10 + tongue));
          const width = Math.max(3, scale * (0.07 + 0.035 * Math.sin(progress * 16 + tongue)));
          ctx.fillStyle = tongue % 3 === 0 ? "#fff0a8" : tongue % 2 ? "#ffad43" : "#ff7130";
          ctx.globalAlpha = fade * (0.58 + 0.3 * Math.sin(progress * 12 + tongue));
          ctx.beginPath(); ctx.moveTo(0, lane * scale * 0.18);
          ctx.quadraticCurveTo(reach * 0.34, lane * scale * 0.7 + drift, reach * 0.72, lane * scale * 0.85 - drift);
          ctx.quadraticCurveTo(reach * 0.92, lane * scale * 0.9 + drift, reach, lane * scale * 0.25);
          ctx.quadraticCurveTo(reach * 0.72, lane * scale * 0.1 - drift, 0, lane * scale * 0.18);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#fff8d2"; ctx.globalAlpha = fade * 0.5;
          ctx.beginPath(); ctx.ellipse(reach * (0.32 + tongue * 0.055), lane * scale * 0.42 + drift, width, width * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore(); continue;
      } else if (effect.type === "saw") {
        const endX = center.x + Math.cos(effect.angle) * effect.range * scale * progress;
        const endY = center.y - Math.sin(effect.angle) * effect.range * scale * progress;
        ctx.strokeStyle = "#f6d56e"; ctx.lineWidth = Math.max(4, scale * 0.18); ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(endX, endY); ctx.stroke();
        ctx.strokeStyle = "#fff4c4"; ctx.lineWidth = Math.max(1.5, scale * 0.045); ctx.stroke();
      } else if (effect.type === "disintegration") {
        // Reach full distance quickly, then leave a bright, readable beam on
        // screen for the complete one-second impact window.
        const reach = Math.min(1, progress * 4);
        const length = effect.range * scale * reach;
        const halfAngle = effect.coneDegrees ? effect.coneDegrees * Math.PI / 360 : Math.PI / 6;
        const left = effect.angle - halfAngle, right = effect.angle + halfAngle;
        const ax = center.x + Math.cos(left) * length, ay = center.y - Math.sin(left) * length;
        const bx = center.x + Math.cos(right) * length, by = center.y - Math.sin(right) * length;
        const tipX = (ax + bx) / 2, tipY = (ay + by) / 2;
        const gradient = ctx.createLinearGradient(center.x, center.y, tipX, tipY);
        gradient.addColorStop(0, "rgba(125,85,255,0.42)");
        gradient.addColorStop(0.55, "rgba(80,205,255,0.62)");
        gradient.addColorStop(1, "rgba(210,155,255,0.22)");
        ctx.globalAlpha = fade;
        ctx.fillStyle = gradient;
        ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(ax, ay); ctx.lineTo(bx, by); ctx.closePath(); ctx.fill();
        ctx.save();
        ctx.globalAlpha = fade * 0.95;
        ctx.shadowColor = "#a98cff";
        ctx.shadowBlur = Math.max(10, scale * 0.32);
        ctx.strokeStyle = "#b9aaff";
        ctx.lineWidth = Math.max(4, scale * 0.11);
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(tipX, tipY); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "#f2f5ff";
        ctx.lineWidth = Math.max(1.8, scale * 0.045);
        ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(tipX, tipY); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
    for (const flame of activeFlames) {
      if (flame.target.eliminated || flame.source.eliminated) continue;
      const a = flame.source.body.getPosition(), b = flame.target.body.getPosition();
      const start = worldToScreen(a.x, a.y + 0.75, scale, offsetX), end = worldToScreen(b.x, b.y + 0.65, scale, offsetX);
      ctx.save(); ctx.globalAlpha = 0.75 * (0.7 + 0.3 * Math.sin(now * 0.025)); ctx.lineCap = "round";
      ctx.strokeStyle = "#ff8a32"; ctx.lineWidth = Math.max(5, scale * 0.22); ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
      ctx.strokeStyle = "#ffe59b"; ctx.lineWidth = Math.max(2, scale * 0.08); ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
      ctx.restore();
    }
  }

  function drawDamagePopups(scale, offsetX) {
    const now = performance.now();
    damagePopups = damagePopups.filter(popup => popup.expires > now);
    for (const popup of damagePopups) {
      const progress = 1 - (popup.expires - now) / 1100;
      const screen = worldToScreen(popup.x, popup.y + progress * 0.42, scale, offsetX);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - progress);
      ctx.textAlign = "center";
      ctx.font = "800 15px system-ui";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#17232b";
      ctx.fillStyle = popup.direct ? "#ffe08a" : "#ffffff";
      const label = popup.positive ? "+" + popup.damage : "-" + popup.damage;
      if (popup.positive) ctx.fillStyle = "#8df0a8";
      ctx.strokeText(label, screen.x, screen.y);
      ctx.fillText(label, screen.x, screen.y);
      ctx.restore();
    }
  }

  function drawProjectile(scale, offsetX) {
    if (!projectile) return;
    const p = projectile.getPosition();
    const screen = worldToScreen(p.x, p.y, scale, offsetX);
    const buzzsaw = projectileAttackBehavior === "ricochet" || projectileAttackBehavior === "terrain-saw";
    const straight = ["sniper", "machine-gun", "shotgun"].includes(projectileAttackBehavior);
    const velocity = projectile.getLinearVelocity();
    // Canvas Y increases downward, so invert the world-space vertical velocity.
    const angle = Math.atan2(-velocity.y, velocity.x);
    const radius = Math.max(3, scale * (buzzsaw ? 0.19 : 0.105));
    ctx.save();
    if (straight) {
      const length = projectileAttackBehavior === "sniper" ? 64 : projectileAttackBehavior === "machine-gun" ? 32 : 6;
      ctx.translate(screen.x, screen.y); ctx.rotate(angle);
      ctx.strokeStyle = "#e8fbff"; ctx.fillStyle = "#fff4c4";
      ctx.lineWidth = projectileAttackBehavior === "shotgun" ? 0 : 2.4;
      if (projectileAttackBehavior === "sniper") ctx.setLineDash([7, 6]);
      if (projectileAttackBehavior === "shotgun") {
        ctx.beginPath(); ctx.arc(0, 0, Math.max(2.5, scale * 0.055), 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.beginPath(); ctx.moveTo(-length, 0); ctx.lineTo(2, 0); ctx.stroke();
      }
      ctx.restore(); return;
    }
    ctx.translate(screen.x, screen.y);
    if (buzzsaw) {
      const spin = performance.now() * 0.025;
      ctx.rotate(spin);
      ctx.fillStyle = "#303a42";
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f3d27a";
      ctx.lineWidth = 2;
      for (let tooth = 0; tooth < 8; tooth++) {
        const angle = tooth * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * radius * 0.72, Math.sin(angle) * radius * 0.72);
        ctx.lineTo(Math.cos(angle) * radius * 1.22, Math.sin(angle) * radius * 1.22);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#202a31";
      ctx.fill();
      ctx.strokeStyle = "#fff2c8";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  function predictTerrainImpact(position, velocity) {
    const gravity = GRAVITY;
    const cellSize = terrainSystem.cellSize;
    const radiusCells = Math.ceil(0.12 / cellSize);
    // Sample the ballistic arc against the same occupancy grid used by
    // projectile/terrain collision, so caves and carved terrain are respected.
    for (let time = 0.025; time <= 12; time += 0.025) {
      const x = position.x + velocity.x * time;
      const y = position.y + velocity.y * time - 0.5 * gravity * time * time;
      if (x < 0.12 || x > WORLD_WIDTH - 0.12 || y < -TERRAIN_DEPTH) {
        return { x: Math.max(0, Math.min(WORLD_WIDTH, x)), y: Math.max(-TERRAIN_DEPTH, y) };
      }
      const column = Math.floor(x / cellSize);
      const row = Math.floor((y - terrainSystem.originY) / cellSize);
      for (let oy = -radiusCells; oy <= radiusCells; oy++) {
        for (let ox = -radiusCells; ox <= radiusCells; ox++) {
          if (ox * ox + oy * oy > radiusCells * radiusCells) continue;
          if (terrainSystem.isSolid(column + ox, row + oy)) {
            return { x, y };
          }
        }
      }
    }
    return { x: position.x + velocity.x * 2, y: Math.max(-TERRAIN_DEPTH, position.y + velocity.y * 2 - 20) };
  }

  function shotCameraFrame(position, velocity, fixedImpact = shotPredictedImpact, zoomOverride = null) {
    // Frame the projectile's remaining arc, not just its current height above
    // the landing point. The ballistic apex is known at launch, so the first
    // camera frame already has enough room for the entire high-angle flight.
    const impact = fixedImpact || predictTerrainImpact(position, velocity);
    const futureApexY = velocity.y > 0
      ? position.y + velocity.y * velocity.y / (2 * GRAVITY)
      : position.y;
    const minY = Math.min(position.y, impact.y);
    const maxY = Math.max(position.y, impact.y, futureApexY);
    const verticalSpan = Math.max(1.2, maxY - minY);
    const horizontalSpan = Math.abs(position.x - impact.x);

    // Reserve a margin around the full arc. As the projectile descends, the
    // remaining bounds contract and the camera naturally zooms back in.
    const verticalScale = canvasHeight * 0.62 / (verticalSpan + 2.5);
    const horizontalScale = canvasWidth * 0.72 / Math.max(5, horizontalSpan + 3);
    const desiredScale = Math.min(verticalScale, horizontalScale);
    const calculatedZoom = Math.max(0.1, Math.min(1.25, desiredScale / baseCameraScale()));
    const zoom = zoomOverride === null ? calculatedZoom : zoomOverride;
    const scale = baseCameraScale() * zoom;

    // Keep the predicted landing point in the lower portion of the frame and
    // the ballistic apex near the top, while tracking the horizontal span.
    const targetY = minY + canvasHeight * 0.22 / scale;
    const lead = Math.sign(velocity.x) * Math.min(0.65, Math.abs(velocity.x) * 0.025);
    return {
      ...clampShotCamera({
        x: (position.x + impact.x) * 0.5 + lead,
        y: targetY
      }, zoom),
      zoom
    };
  }

  function render() {
    if (panKeys.left || panKeys.right || panKeys.up || panKeys.down) {
      const panSpeed = 8 / Math.max(0.4, cameraZoom);
      cameraX += ((panKeys.right ? 1 : 0) - (panKeys.left ? 1 : 0)) * panSpeed / 60;
      cameraY += ((panKeys.up ? 1 : 0) - (panKeys.down ? 1 : 0)) * panSpeed / 60;
      cameraUserControlled = true;
      cameraTransitionPhase = null;
      cameraTargetX = cameraX;
      cameraTargetY = cameraY;
    }
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    if (clusterCameraActive && (clusterBombs.length || performance.now() < clusterCameraHoldUntil)) {
      const points = [...clusterBombs.map(b => b.body.getPosition()), ...explosionEffects.filter(e => e.clusterBomblet).map(e => ({x:e.x,y:e.y}))];
      if (points.length) { const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y)); const pad=2,spanX=Math.max(3,maxX-minX+pad*2),spanY=Math.max(3,maxY-minY+pad*2); const fit=Math.max(0.32,Math.min(0.82,Math.min(canvasWidth/(baseCameraScale()*spanX),canvasHeight/(baseCameraScale()*spanY))*0.84)); const target=clampShotCamera({x:(minX+maxX)/2,y:(minY+maxY)/2},fit); cameraZoom+=(fit-cameraZoom)*0.14;cameraX+=(target.x-cameraX)*0.24;cameraY+=(target.y-cameraY)*0.24;cameraTargetX=cameraX;cameraTargetY=cameraY;cameraTargetZoom=cameraZoom;cameraTransitionPhase="shot"; }
      if (!clusterBombs.length && performance.now()>=clusterCameraHoldUntil) clusterCameraActive=false;
    } else if (machineGunCameraTarget && scatterPellets.length) {
      const p = machineGunCameraTarget.getPosition();
      const scale = baseCameraScale() * cameraZoom;
      const sx = canvasWidth * 0.5 + (p.x - cameraX) * scale;
      const sy = canvasHeight * 0.5 - (p.y - cameraY) * scale;
      if (machineGunCameraMode === "scatter" && scatterPellets.length) {
        const positions = [
          ...scatterCameraPoints,
          ...scatterPellets.map(item => item.body.getPosition())
        ];
        const minX = Math.min(...positions.map(point => point.x));
        const maxX = Math.max(...positions.map(point => point.x));
        const minY = Math.min(...positions.map(point => point.y));
        const maxY = Math.max(...positions.map(point => point.y));
        // Include the terrain under the complete shot spread so the camera
        // frames both the bomblets and where they are going to land.
        const groundPoints = Array.from({ length: 9 }, (_, index) => {
          const x = minX + (maxX - minX) * index / 8;
          return { x, y: terrainSystem.surfaceAt(x) };
        });
        positions.push(...groundPoints);
        const groundMinY = Math.min(...groundPoints.map(point => point.y));
        const padding = 2.1;
        const spanX = Math.max(2.8, maxX - minX + padding * 2);
        const framedMinY = Math.min(minY, groundMinY);
        const spanY = Math.max(2.8, maxY - framedMinY + padding * 2);
        const fitZoom = Math.max(0.28, Math.min(0.78,
          Math.min(canvasWidth / (baseCameraScale() * spanX),
                   canvasHeight / (baseCameraScale() * spanY)) * 0.82));
        const target = clampShotCamera({
          x: (minX + maxX) * 0.5,
          y: (framedMinY + maxY) * 0.5
        }, fitZoom);
        cameraZoom += (fitZoom - cameraZoom) * 0.12;
        cameraX += (target.x - cameraX) * 0.22;
        cameraY += (target.y - cameraY) * 0.22;
        cameraTargetX = cameraX; cameraTargetY = cameraY; cameraTargetZoom = cameraZoom;
        cameraTransitionPhase = "shot";
      } else {
        const v = machineGunCameraTarget.getLinearVelocity();
        const screenX = canvasWidth * (v.x >= 0 ? 0.42 : 0.58);
        const screenY = canvasHeight * 0.36;
        const rawTarget = {
          x: p.x + (canvasWidth * 0.5 - screenX) / scale,
          y: p.y + (screenY - canvasHeight * 0.5) / scale
        };
        const target = clampShotCamera(rawTarget, cameraZoom);
        cameraX += (target.x - cameraX) * 0.30;
        cameraY += (target.y - cameraY) * 0.30;
        cameraTargetX = cameraX; cameraTargetY = cameraY;
        cameraTransitionPhase = "shot";
      }
    } else if (projectile && projectileCameraTracking) {
      const p = projectile.getPosition();
      const velocity = projectile.getLinearVelocity();
      const fullArcFrame = shotCameraFrame(p, velocity, shotPredictedImpact);
      // Pull back quickly as the projectile climbs. A cubic ease-out gets
      // most of the required zoom in early, before a fast shot can leave view.
      const climb = Math.max(0, shotCameraApexY - shotCameraLaunchY);
      const heightProgress = climb > 0.05
        ? Math.max(0, Math.min(1, (p.y - shotCameraLaunchY) / climb))
        : 1;
      const zoomProgress = 1 - Math.pow(1 - heightProgress, 3);
      const progressiveZoom = shotCameraStartZoom +
        (fullArcFrame.zoom - shotCameraStartZoom) * zoomProgress;
      cameraZoom += (progressiveZoom - cameraZoom) * 0.28;

      // Zoom around the projectile, not the center of the canvas. Keep it
      // slightly behind the direction of travel so the landing area remains
      // visible ahead of it.
      const scale = baseCameraScale() * cameraZoom;
      const screenX = canvasWidth * (velocity.x >= 0 ? 0.42 : 0.58);
      const screenY = canvasHeight * 0.36;
      const anchoredCamera = clampShotCamera({
        x: p.x + (canvasWidth * 0.5 - screenX) / scale,
        y: p.y + (screenY - canvasHeight * 0.5) / scale
      }, cameraZoom);
      cameraX = anchoredCamera.x;
      cameraY = anchoredCamera.y;
      cameraTargetX = cameraX;
      cameraTargetY = cameraY;
      cameraTargetZoom = cameraZoom;
      cameraTransitionPhase = "shot";
    } else if (cameraTransitionPhase === "ragdoll" && shotRagdollFocus.length) {
      const points = [];
      for (const character of shotRagdollFocus) {
        if (character.eliminated || !character.rig) continue;
        for (const body of character.rig.bodies) points.push(body.getPosition());
      }
      if (points.length) {
        const minX = Math.min(...points.map(point => point.x));
        const maxX = Math.max(...points.map(point => point.x));
        const minY = Math.min(...points.map(point => point.y));
        const maxY = Math.max(...points.map(point => point.y));
        const padding = 1.15;
        const spanX = Math.max(2.8, maxX - minX + padding * 2);
        const spanY = Math.max(2.8, maxY - minY + padding * 2);
        const fitZoom = Math.max(0.38, Math.min(1.05,
          Math.min(canvasWidth / (baseCameraScale() * spanX),
                   canvasHeight / (baseCameraScale() * spanY)) * 0.78));
        const target = clampShotCamera({
          x: (minX + maxX) * 0.5,
          y: (minY + maxY) * 0.5
        }, fitZoom);
        cameraZoom += (fitZoom - cameraZoom) * 0.10;
        cameraX += (target.x - cameraX) * 0.18;
        cameraY += (target.y - cameraY) * 0.18;
        cameraTargetX = cameraX;
        cameraTargetY = cameraY;
        cameraTargetZoom = cameraZoom;
      }
    } else if (cameraTransitionPhase === "shot") {
      cameraTransitionPhase = null;
      cameraHoldUntil = performance.now() + 1800;
    } else if (!pendingTurnChange && !gameOver && !cameraUserControlled &&
        !cameraTransitionPhase && performance.now() > cameraHoldUntil) {
      const target = activeCameraTarget();
      cameraTargetX = target.x; cameraTargetY = target.y; cameraTargetZoom = target.zoom;
    }

    if (cameraTransitionPhase === "turn" &&
        cameraTransitionFrom && cameraTransitionOverview && cameraTransitionTarget) {
      const elapsed = Math.max(0, performance.now() - cameraTransitionStarted);
      const t = Math.min(1, elapsed / cameraTransitionDuration);
      // Slow start and finish, with the mild zoom-out centered in the pan.
      const eased = t * t * (3 - 2 * t);
      const zoomPulse = Math.sin(Math.PI * t);
      const desiredZoom = 1 - 0.1 * zoomPulse;
      const target = {
        x: cameraTransitionFrom.x + (cameraTransitionTarget.x - cameraTransitionFrom.x) * eased,
        y: cameraTransitionFrom.y + (cameraTransitionTarget.y - cameraTransitionFrom.y) * eased
      };
      const bounded = clampCamera(target, desiredZoom);
      cameraX = bounded.x;
      cameraY = bounded.y;
      cameraZoom = desiredZoom;
      cameraTransitionPhase = t >= 1 ? null : "turn";
      if (t >= 1) {
        cameraX = cameraTargetX = cameraTransitionTarget.x;
        cameraY = cameraTargetY = cameraTransitionTarget.y;
        cameraZoom = cameraTargetZoom = 1;
        cameraTransitionFrom = cameraTransitionOverview = cameraTransitionTarget = null;
      }
    } else if (!projectile && !cameraTransitionPhase) {
      cameraX += (cameraTargetX - cameraX) * 0.045;
      cameraY += (cameraTargetY - cameraY) * 0.045;
      cameraZoom += (cameraTargetZoom - cameraZoom) * 0.045;
    }
    // During flight, preserve the shot camera's unbounded sky framing.
    // The ordinary world clamp would otherwise pull it back down every frame.
    const boundedCamera = projectile || machineGunCameraMode === "scatter"
      ? clampShotCamera({ x: cameraX, y: cameraY }, cameraZoom)
      : clampCamera({ x: cameraX, y: cameraY }, cameraZoom);
    cameraX = boundedCamera.x;
    cameraY = boundedCamera.y;
    const scale = baseCameraScale() * cameraZoom;
    const offsetX = canvasWidth * 0.5 - cameraX * scale;
    const sky = ctx.createLinearGradient(0, 0, 0, canvasHeight);
    sky.addColorStop(0, "#9fc7d6");
    sky.addColorStop(1, "#d8e5d9");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    ctx.fillStyle = "#ffffff55";
    ctx.beginPath();
    ctx.arc(canvasWidth * 0.78, canvasHeight * 0.18, Math.min(34, canvasWidth * 0.035), 0, Math.PI * 2);
    ctx.fill();

    drawTerrain(scale, offsetX);
    drawExplosions(scale, offsetX);
    drawSpecialEffects(scale, offsetX);
    hazards?.draw(ctx, (x, y) => worldToScreen(x, y, scale, offsetX), performance.now());
    characters.forEach(character => drawCharacter(character, scale, offsetX));
    drawActiveMarker(scale, offsetX);
    drawAim(scale, offsetX);
    drawProjectile(scale, offsetX);
    drawClusterBombs(scale, offsetX);
    drawScatterPellets(scale, offsetX);
    drawDamagePopups(scale, offsetX);

    if (characters.some(c => c.eliminated)) {
      ctx.fillStyle = "#101820b9";
      ctx.fillRect(0, canvasHeight - 34, canvasWidth, 34);
      ctx.fillStyle = "#fff";
      ctx.font = "12px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("Boundary elimination registered · reset to continue testing", canvasWidth / 2, canvasHeight - 13);
    }
  }

  function frame(timestamp) {
    if (!lastFrame) lastFrame = timestamp;
    const elapsed = Math.min((timestamp - lastFrame) / 1000, 0.05);
    lastFrame = timestamp;
    accumulator += elapsed;
    while (accumulator >= FIXED_STEP) {
      moveActive();
      updateCharacterRigs();
      // Four physics substeps per 50 Hz game update improve terrain contact
      // reliability during fast articulated impacts and crater-wall collisions.
      for (let substep = 0; substep < 4; substep++) {
        world.step(FIXED_STEP / 4, 90, 30);
      }
      tickClusterBombs();
      tickScatterPellets();
      detectProjectileImpact();
      tickFlameEffects(FIXED_STEP);
      if (!projectile && !pendingImpact && !pendingMineBlast) {
        pendingMineBlast = hazards?.triggerNearby(characters) || null;
      }
      if (pendingImpact || pendingMineBlast) {
        pendingImpact = false;
        explode();
      }
      for (const event of (!pendingTurnChange && !gameOver
        ? hazards?.tickFire(activeCharacter(), turnNumber) : []) || []) {
        const character = event.character;
        if (character.eliminated) continue;
        const damage = Math.min(character.health, event.damage);
        character.health = Math.max(0, character.health - damage);
        CombatRules.recordDamage(null, character, damage);
        damagePopups.push({
          x: character.body.getPosition().x,
          y: character.body.getPosition().y + 0.9,
          damage, direct: false, expires: performance.now() + 1100
        });
        if (character.health <= 0) {
          character.eliminated = true;
          CombatRules.recordElimination(null, character);
          character.destroy();
        }
      }
      checkBoundaries();
      updateRigStability();
      updateTurnTransition();
      accumulator -= FIXED_STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  function cancelPullback() {
    if (pullbackPointer !== null && canvas.hasPointerCapture?.(pullbackPointer)) canvas.releasePointerCapture(pullbackPointer);
    pullbackPointer = null;
    pullbackOrigin = null;
    pullbackDistance = 0;
    statusEl.textContent = "Aim cancelled";
    updateHud();
  }

  function updatePullbackAim(event) {
    if (!pullbackPointer) return;
    const rect = canvas.getBoundingClientRect();
    if (!pullbackOrigin) return;
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    const dx = pullbackOrigin.x - pointerX;
    const dy = pointerY - pullbackOrigin.y;
    const pullDistance = Math.hypot(dx, dy);
    pullbackDistance = pullDistance;
    if (pullDistance < 18) return;
    let degrees = Math.atan2(dy, dx) * 180 / Math.PI;
    degrees = (degrees + 360) % 360;
    angleInput.value = String(Math.round(degrees));
    powerInput.value = String(Math.max(10, Math.min(100, Math.round(pullDistance / 1.65))));
    setAimLabels();
    saveActiveAim();
  }

  function saveActiveAim() {
    const character = activeCharacter();
    if (!character) return;
    character.aimAngle = Number(angleInput.value);
    character.aimPower = Number(powerInput.value);
  }

  function restoreActiveAim() {
    const character = activeCharacter();
    if (!character) return;
    angleInput.value = String(character.aimAngle);
    powerInput.value = String(character.aimPower);
    setAimLabels();
  }

  function finishTurnChange() {
    const next = turnOrder.advance();
    turnNumber++;
    if (!next) {
      gameOver = true;
      const blueAlive = characters.some(c => !c.eliminated && c.team === 0);
      const redAlive = characters.some(c => !c.eliminated && c.team === 1);
      matchResult = blueAlive ? "Blue wins" : redAlive ? "Red wins" : "Draw";
      statusEl.textContent = matchResult === "Draw" ? "Match draw" : matchResult + " team wins";
    } else {
      activeIndex = characters.indexOf(next);
    }
    pendingTurnChange = false;
    aiScheduledCharacter = null;
    aiThinkingUntil = 0;
    aiMovementAutoEnd = false;
    turnTransitionElapsed = 0;
    turnCameraHoldUntil = 0;
    cameraHoldUntil = 0;
    turnSettleHoldStarted = false;
    turnSettleHoldDuration = 1000;
    shotRagdollFocus = [];
    turnSettleCharacters = null;
    blockedTurnTime = 0;
    selectedAttackType = "normal";
    activeCanActLastFrame = canAct(activeCharacter());
    restoreActiveAim();
    frameActiveCharacter(true);
    updateHud();
  }

  function changeTurn() {
    if (projectile || scatterPellets.length || pendingTurnChange) return;
    saveActiveAim();
    WeaponSystem.completeTurn(activeCharacter()?.weaponState);
    held = { left: false, right: false, jump: false };
    jumpBufferTime = 0;
    coyoteTime = 0;
    tapMoveDirection = 0;
    tapMoveRemaining = 0;
    jumpQueued = false;
    activeAction = null;
    pendingTurnChange = true;
    if (shotRagdollFocus.length) {
      cameraTransitionPhase = "ragdoll";
      cameraHoldUntil = Number.POSITIVE_INFINITY;
    } else {
      cameraTransitionPhase = null;
    }
    turnSettleHoldStarted = false;
    turnTransitionElapsed = 0;
    blockedTurnTime = 0;
    statusEl.textContent = "Turn transition — waiting for the combatants to settle";
    updateHud();
  }

  function updateTurnTransition() {
    if (pendingTurnChange) {
      turnTransitionElapsed += FIXED_STEP;
      const settling = turnSettleCharacters || [];
      const allSlow = settling.every(character => {
        if (character.eliminated) return true;
        if (character.mode === "active") {
          return character.body.getLinearVelocity().length() < 0.55;
        }
        const rig = character.rig;
        const averageSpeed = rig.bodies.reduce(
          (sum, body) => sum + body.getLinearVelocity().length(), 0
        ) / rig.bodies.length;
        const averageSpin = rig.bodies.reduce(
          (sum, body) => sum + Math.abs(body.getAngularVelocity()), 0
        ) / rig.bodies.length;
        return averageSpeed < 0.55 && averageSpin < 1.5;
      });
      // Give the impact a proper viewing window, then advance once the
      // affected ragdolls have settled. The cap prevents a physics edge case
      // from locking the match indefinitely.
      const hasRagdollSettle = Boolean(turnSettleCharacters?.length);
      const minimumSettleTime = hasRagdollSettle ? 1.8 : 0.08;
      if (hasRagdollSettle && turnTransitionElapsed >= minimumSettleTime && allSlow && !turnSettleHoldStarted) {
        turnSettleHoldStarted = true;
        turnCameraHoldUntil = Math.max(turnCameraHoldUntil, performance.now() + turnSettleHoldDuration);
      }
      if ((turnTransitionElapsed >= minimumSettleTime && allSlow &&
           performance.now() >= turnCameraHoldUntil) || turnTransitionElapsed >= 12) {
        finishTurnChange();
      }
      return;
    }

    const active = activeCharacter();
    if (active && !canAct(active) && !projectile) {
      blockedTurnTime += FIXED_STEP;
      if (blockedTurnTime >= 3) changeTurn();
    } else {
      blockedTurnTime = 0;
    }

    const activeReady = canAct(active);
    if (activeReady !== activeCanActLastFrame) {
      activeCanActLastFrame = activeReady;
      updateHud();
    }

    if (gameMode === "cpu" && active?.team === 1 && activeReady &&
        !activeAction && !projectile && !pendingTurnChange && !gameOver) {
      if (aiScheduledCharacter !== active) {
        aiScheduledCharacter = active;
        aiThinkingUntil = performance.now() + 420;
      } else if (performance.now() >= aiThinkingUntil) {
        aiScheduledCharacter = null;
        executeCpuTurn(active);
      }
    } else if (gameMode !== "cpu" || active?.team !== 1) {
      aiScheduledCharacter = null;
    }
  }

  function bindHoldButton(id, key) {
    const button = document.getElementById(id);
    let pressedAt = 0;
    const start = event => {
      event.preventDefault();
      if (gameMode === "cpu" && activeCharacter()?.team === 1) return;
      pressedAt = Date.now();
      held[key] = true;
      if (key === "jump") {
        jumpQueued = true;
        jumpBufferTime = 0.16;
      }
      button.setPointerCapture?.(event.pointerId);
    };
    const stop = event => {
      event.preventDefault();
      held[key] = false;
      if (key === "jump") jumpQueued = false;
      if ((key === "left" || key === "right") && Date.now() - pressedAt < 180) {
        tapMoveDirection = key === "right" ? 1 : -1;
        tapMoveRemaining = 0.28;
      }
    };
    button.addEventListener("selectstart", event => event.preventDefault());
    button.addEventListener("contextmenu", event => event.preventDefault());
    button.addEventListener("dragstart", event => event.preventDefault());
    button.addEventListener("pointerdown", start);
    button.addEventListener("pointerup", stop);
    button.addEventListener("pointercancel", stop);
    button.addEventListener("lostpointercapture", stop);
  }

  function renderDraft() {
    const state = draft.getState();
    aiDifficultyInput.disabled = gameMode !== "cpu";
    const currentTeam = state.currentTeam;
    const teamName = currentTeam === 0 ? "Blue" : "Red";
    document.getElementById("draft-turn").textContent = state.complete
      ? "Draft complete — ready to battle"
      : `${teamName} team · Pick ${state.pickNumber} of ${state.totalPicks}`;
    document.getElementById("draft-progress").textContent = `${state.teams[0].length}/${blueTeamSize} Blue · ${state.teams[1].length}/${redTeamSize} Red`;
    for (const team of [0, 1]) {
      const list = document.getElementById(team === 0 ? "blue-roster" : "red-roster");
      list.innerHTML = Array.from({ length: 8 }, (_, index) => {
        const character = state.teams[team][index];
        return character
          ? `<li><strong>${index + 1}. ${character.name}</strong><span>${character.role}</span></li>`
          : `<li class="empty-pick" aria-hidden="true"></li>`;
      }).join("");
    }
    const pool = document.getElementById("draft-pool");
    pool.dataset ||= {};
    const availableIds = new Set(state.available.map(character => character.id));
    if (pool.dataset.initialized !== "true") {
      pool.innerHTML = CharacterRoster.map(character =>
        `<button class="draft-character" type="button" data-character-id="${character.id}"><strong>${character.name}</strong><span>${character.role}</span><small>${character.special}</small></button>`
      ).join("");
      pool.dataset.initialized = "true";
      pool.addEventListener?.("click", event => {
        const button = event.target.closest("button[data-character-id]");
        if (!button || button.disabled || !draft) return;
        if (gameMode === "cpu" && draft.currentTeam === 1) return;
        draft.pick(button.dataset.characterId);
        advanceCpuPicks();
      });
    }
    pool.querySelectorAll("button[data-character-id]").forEach(button => {
      const available = availableIds.has(button.dataset.characterId);
      button.classList.toggle("draft-character-picked", !available);
      button.disabled = !available;
      button.setAttribute("aria-hidden", String(!available));
    });
    document.getElementById("draft-cpu-pick").disabled = state.complete || (gameMode === "cpu" && currentTeam !== 1);
    document.getElementById("draft-random-pick").disabled = state.complete;
    document.getElementById("draft-finish-random").disabled = state.complete;
    document.getElementById("draft-start").disabled = !state.complete;
    document.getElementById("draft-cpu-pick").textContent = gameMode === "cpu" ? "CPU pick" : "Auto pick";
    fitButtonLabels(document.querySelector?.(".draft-actions"));
  }

  function advanceCpuPicks() {
    if (gameMode === "cpu") {
      while (!draft.complete && draft.currentTeam === 1) draft.pickCpu();
    }
    renderDraft();
  }

  function openDraft() {
    if (!Draft || !CharacterRoster) return;
    blueTeamSize = Number(document.getElementById("blue-team-size").value) || 4;
    redTeamSize = Number(document.getElementById("red-team-size").value) || 4;
    draft = Draft.create({ roster: CharacterRoster, picksPerTeam: [blueTeamSize, redTeamSize], firstTeam: 0 });
    draftedTeams = null;
    draftFirstTeam = null;
    document.getElementById("draft-start").textContent = "Flip coin";
    document.getElementById("draft-screen").hidden = false;
    renderDraft();
  }

  function startDraftedMatch() {
    const state = draft.getState();
    if (!state.complete) return;
    if (draftFirstTeam === null) {
      draftFirstTeam = TeamTurnOrder.flipCoin();
      const firstTeamName = draftFirstTeam === 0 ? "Blue" : "Red";
      document.getElementById("draft-turn").textContent = `Coin toss: ${firstTeamName} goes first`;
      document.getElementById("draft-start").textContent = "Start match";
      return;
    }
    draftedTeams = state.teams;
    seed = randomSeed();
    document.getElementById("draft-screen").hidden = true;
    createWorld(draftedTeams, draftFirstTeam);
  }

  document.getElementById("game-mode").addEventListener("change", event => {
    gameMode = event.target.value;
    openDraft();
  });
  aiDifficultyInput.addEventListener("change", () => {
    aiDifficulty = aiDifficultyInput.value;
  });
  document.getElementById("blue-team-size").addEventListener("change", openDraft);
  document.getElementById("red-team-size").addEventListener("change", openDraft);
  document.getElementById("draft-cpu-pick").addEventListener("click", () => {
    if (draft.complete || (gameMode === "cpu" && draft.currentTeam !== 1)) return;
    draft.pickCpu();
    advanceCpuPicks();
  });
  document.getElementById("draft-random-pick").addEventListener("click", () => {
    if (draft.complete) return;
    draft.pickRandom();
    advanceCpuPicks();
  });
  document.getElementById("draft-finish-random").addEventListener("click", () => {
    draft.finishRandom();
    renderDraft();
  });
  document.getElementById("draft-start").addEventListener("click", startDraftedMatch);

  hazardsButton.addEventListener("click", () => {
    hazardsEnabled = !hazardsEnabled;
    updateHud();
    statusEl.textContent = "Hazards " + (hazardsEnabled ? "enabled" : "disabled") + " for the next game";
  });
  document.getElementById("new-map").addEventListener("click", openDraft);
  angleDial?.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    angleDialPointer = event.pointerId;
    angleDialPointerStartX = event.clientX;
    angleDialPointerStartAngle = angleDialTarget;
    angleDialLastX = event.clientX;
    angleDialLastTime = performance.now();
    angleDial.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  angleDial?.addEventListener("pointermove", event => {
    if (angleDialPointer !== event.pointerId) return;
    const now = performance.now();
    const delta = (event.clientX - angleDialPointerStartX) /
      (ANGLE_DIAL_PIXELS_PER_DEGREE * 1.25);
    angleDialTarget = angleDialPointerStartAngle - delta;
    angleInput.value = String(((Math.round(angleDialTarget) % 360) + 360) % 360);
    angleDialLastX = event.clientX;
    angleDialLastTime = now;
    setAimLabels();
    saveActiveAim();
  });
  const releaseAngleDial = event => {
    if (angleDialPointer !== event.pointerId) return;
    const now = performance.now();
    const elapsed = (now - angleDialLastTime) / 1000;
    if (elapsed > 0.005 && elapsed < 0.12) {
      const releaseSpeed = -(event.clientX - angleDialLastX) /
        ANGLE_DIAL_PIXELS_PER_DEGREE / elapsed;
      angleDialVelocity = releaseSpeed * ANGLE_DIAL_FLICK_BOOST;
      if (!angleDialAnimating) {
        angleDialAnimating = true;
        angleDialLastFrame = 0;
        requestAnimationFrame(animateAngleDial);
      }
    }
    angleDialPointer = null;
  };
  angleDial?.addEventListener("pointerup", releaseAngleDial);
  angleDial?.addEventListener("pointercancel", releaseAngleDial);
  angleDial?.addEventListener("lostpointercapture", releaseAngleDial);
  angleDial?.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    angleInput.value = String(((Number(angleInput.value) +
      (event.key === "ArrowRight" ? step : -step)) % 360 + 360) % 360);
    setAimLabels();
    saveActiveAim();
  });

  fireButton.addEventListener("click", () => fire(selectedAttackType));
  specialButton.addEventListener("click", () => {
    const character = activeCharacter();
    if (!WeaponSystem.canUseSpecial(character?.weaponState)) return;
    selectedAttackType = selectedAttackType === "special" ? "normal" : "special";
    statusEl.textContent = selectedAttackType === "special"
      ? "Special selected — Fire or release a canvas pullback to use it"
      : "Normal shot selected";
    updateHud();
  });
  endTurnButton.addEventListener("click", changeTurn);
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch") {
      cameraPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (cameraPointers.size >= 2) {
        pullbackPointer = null;
        pullbackOrigin = null;
        pullbackDistance = 0;
        const points = Array.from(cameraPointers.values());
        const midpoint = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
        touchGesture = { midpoint, distance: Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y), x: cameraX, y: cameraY, zoom: cameraZoom };
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
    }
    if (event.button === 1 || event.button === 2) {
      cameraPanPointer = event.pointerId;
      cameraPanLast = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if ((gameMode === "cpu" && activeCharacter()?.team === 1) || projectile || activeAction === "move" || activeAction === "attack") return;
    const character = activeCharacter();
    if (!canAct(character)) return;
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    pullbackOrigin = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    pullbackPointer = event.pointerId;
    pullbackDistance = 0;
    updateHud();
    canvas.setPointerCapture(event.pointerId);
    updatePullbackAim(event);
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" && cameraPointers.has(event.pointerId)) {
      cameraPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchGesture && cameraPointers.size >= 2) {
        const points = Array.from(cameraPointers.values());
        const midpoint = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
        const distance = Math.max(24, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
        const rect = canvas.getBoundingClientRect();
        const anchorX = midpoint.x - rect.left - canvasWidth * 0.5;
        const anchorY = midpoint.y - rect.top - canvasHeight * 0.5;
        const oldScale = baseCameraScale() * touchGesture.zoom;
        const worldX = touchGesture.x + (touchGesture.midpoint.x - (rect.left + canvasWidth * 0.5)) / oldScale;
        const worldY = touchGesture.y - (touchGesture.midpoint.y - (rect.top + canvasHeight * 0.5)) / oldScale;
        cameraZoom = Math.max(0.4, Math.min(2.4, touchGesture.zoom * distance / touchGesture.distance));
        cameraUserControlled = true;
        cameraTransitionPhase = null;
        const newScale = baseCameraScale() * cameraZoom;
        cameraX = worldX - anchorX / newScale;
        cameraY = worldY + anchorY / newScale;
        cameraTargetX = cameraX; cameraTargetY = cameraY; cameraTargetZoom = cameraZoom;
        event.preventDefault();
        return;
      }
    }
    if (cameraPanPointer === event.pointerId && cameraPanLast) {
      const scale = baseCameraScale() * cameraZoom;
      cameraUserControlled = true;
      cameraTransitionPhase = null;
      cameraX -= (event.clientX - cameraPanLast.x) / scale;
      cameraY += (event.clientY - cameraPanLast.y) / scale;
      cameraTargetX = cameraX; cameraTargetY = cameraY;
      cameraPanLast = { x: event.clientX, y: event.clientY };
      event.preventDefault();
      return;
    }
    if (pullbackPointer !== event.pointerId) return;
    event.preventDefault();
    updatePullbackAim(event);
  });
  const finishPullback = event => {
    if (cameraPointers.has(event.pointerId)) {
      const wasGesture = Boolean(touchGesture);
      cameraPointers.delete(event.pointerId);
      if (cameraPointers.size < 2) touchGesture = null;
      if (wasGesture) {
        event.preventDefault();
        return;
      }
    }
    if (cameraPanPointer === event.pointerId) {
      cameraPanPointer = null; cameraPanLast = null;
      event.preventDefault();
      return;
    }
    if (pullbackPointer !== event.pointerId) return;
    event.preventDefault();
    updatePullbackAim(event);
    const shouldFire = pullbackDistance >= 18;
    pullbackPointer = null;
    pullbackOrigin = null;
    pullbackDistance = 0;
    updateHud();
    if (shouldFire) fire(selectedAttackType);
  };
  canvas.addEventListener("pointerup", finishPullback);
  canvas.addEventListener("pointercancel", event => {
    cameraPointers.delete(event.pointerId);
    if (cameraPointers.size < 2) touchGesture = null;
    if (cameraPanPointer === event.pointerId) { cameraPanPointer = null; cameraPanLast = null; }
    if (pullbackPointer === event.pointerId) {
      pullbackPointer = null;
      pullbackOrigin = null;
      pullbackDistance = 0;
      updateHud();
    }
  });
  angleInput.addEventListener("input", () => {
    setAimLabels();
    saveActiveAim();
  });
  // Motion-reactive power wedge: the canvas is purely decorative; the
  // native range input remains authoritative for value, keyboard, and touch.
  const powerWedgeCanvas = document.getElementById("power-wedge-canvas");
  const powerWedgeContext = typeof powerWedgeCanvas?.getContext === "function"
    ? powerWedgeCanvas.getContext("2d")
    : null;
  let powerWedgeLastX = null;
  let powerWedgeEnergy = 0;
  let powerWedgeLastFrame = 0;

  function drawPowerWedgeCrackle(ctx, activeX, edgeTopY, energy, leftX, bottomY) {
    if (energy <= 0.02 || activeX <= leftX + 1.5) return;
    const edgeHeight = Math.max(2, bottomY - edgeTopY);
    const maxFilaments = Math.min(20, Math.max(4, Math.round(edgeHeight * 0.8)));
    const count = Math.ceil(maxFilaments * energy);
    for (let i = 0; i < count; i++) {
      if (Math.random() < 0.18) continue;
      const x0 = activeX + (Math.random() - 0.5) * 2.5;
      const y0 = edgeTopY + Math.random() * edgeHeight;
      const x1 = x0 + (Math.random() - 0.45) * 5;
      const y1 = Math.max(edgeTopY - 2, Math.min(bottomY + 2, y0 + (Math.random() - 0.5) * 5));
      const x2 = x1 + (Math.random() - 0.45) * 4.5;
      const y2 = Math.max(edgeTopY - 2, Math.min(bottomY + 2, y1 + (Math.random() - 0.5) * 4.5));
      const hot = Math.random() < 0.45;
      const alpha = Math.min(1, energy * 1.25);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = hot
        ? "rgba(255,240,240," + (0.85 * alpha) + ")"
        : "rgba(255,65,65," + (0.8 * alpha) + ")";
      ctx.lineWidth = hot ? 0.9 : 0.8;
      ctx.shadowColor = hot ? "#ff3b3b" : "#ff1414";
      ctx.shadowBlur = (hot ? 8 : 11) * alpha;
      ctx.stroke();
      ctx.restore();
    }
  }

  function renderPowerWedge(now) {
    if (!powerWedgeContext || !powerWedgeCanvas) return;
    const ctx = powerWedgeContext;
    const width = powerWedgeCanvas.width;
    const height = powerWedgeCanvas.height;
    const leftX = 10;
    const rightX = width - 10;
    const topY = 8;
    const bottomY = height - 8;
    const min = Number(powerInput.min) || 0;
    const max = Number(powerInput.max) || 100;
    const value = Number(powerInput.value) || min;
    const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const activeX = leftX + ratio * (rightX - leftX);

    if (powerWedgeLastX === null) powerWedgeLastX = activeX;
    const delta = Math.abs(activeX - powerWedgeLastX);
    powerWedgeLastX = activeX;
    if (delta > 0.05) {
      powerWedgeEnergy = Math.min(1, Math.max(powerWedgeEnergy, 0.45) + delta * 0.12);
    } else {
      powerWedgeEnergy *= 0.82;
      if (powerWedgeEnergy < 0.02) powerWedgeEnergy = 0;
    }

    const pulse = 0.5 + 0.5 * Math.sin(now * 0.012) * 0.65 +
      (0.5 + 0.5 * Math.sin(now * 0.047 + 1.3)) * 0.35 * 0.5;
    const glow = Math.min(1, pulse * 0.7 + powerWedgeEnergy * 0.45);
    ctx.clearRect(0, 0, width, height);

    function traceWedge() {
      ctx.beginPath();
      ctx.moveTo(leftX, bottomY);
      ctx.lineTo(rightX, topY);
      ctx.lineTo(rightX, bottomY);
      ctx.closePath();
    }

    ctx.save();
    traceWedge();
    ctx.fillStyle = "#1f232e";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#383f52";
    ctx.stroke();
    ctx.restore();

    if (ratio > 0) {
      const edgeHeight = Math.max(0, ratio * (bottomY - topY));
      const edgeTopY = bottomY - edgeHeight;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, activeX, height);
      ctx.clip();
      traceWedge();
      const gradient = ctx.createLinearGradient(leftX, bottomY, rightX, topY);
      gradient.addColorStop(0, "#b91c1c");
      gradient.addColorStop(0.55, "#ef4444");
      gradient.addColorStop(1, "#ff5a5a");
      ctx.fillStyle = gradient;
      ctx.shadowColor = "#ff1e1e";
      ctx.shadowBlur = 16 + glow * 10;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(leftX, bottomY);
      ctx.lineTo(rightX, topY);
      ctx.strokeStyle = "rgba(255,228,228," + (0.65 + glow * 0.35) + ")";
      ctx.lineWidth = 1.5;
      ctx.shadowColor = "#ff6b6b";
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.restore();
      drawPowerWedgeCrackle(ctx, activeX, edgeTopY, powerWedgeEnergy, leftX, bottomY);
    }

    powerWedgeLastFrame = now;
    requestAnimationFrame(renderPowerWedge);
  }

  if (powerWedgeContext) requestAnimationFrame(renderPowerWedge);

  powerInput.addEventListener("input", () => {
    setAimLabels();
    saveActiveAim();
  });
  bindHoldButton("move-left", "left");
  bindHoldButton("move-right", "right");
  bindHoldButton("jump", "jump");

  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const pointerX = event.clientX - rect.left - canvasWidth * 0.5;
    const pointerY = event.clientY - rect.top - canvasHeight * 0.5;
    const oldScale = baseCameraScale() * cameraZoom;
    const worldX = cameraX + pointerX / oldScale;
    const worldY = cameraY - pointerY / oldScale;
    cameraZoom = Math.max(0.4, Math.min(2.4, cameraZoom * Math.exp(-event.deltaY * 0.0015)));
    cameraUserControlled = true;
    cameraTransitionPhase = null;
    const newScale = baseCameraScale() * cameraZoom;
    cameraX = worldX - pointerX / newScale;
    cameraY = worldY + pointerY / newScale;
    cameraTargetX = cameraX; cameraTargetY = cameraY; cameraTargetZoom = cameraZoom;
  }, { passive: false });

  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && pullbackPointer !== null) {
      cancelPullback();
      event.preventDefault();
      return;
    }
    if (event.key === "+" || event.key === "=") {
      cameraZoom = Math.min(2.4, cameraZoom * 1.12);
      cameraUserControlled = true;
      cameraTransitionPhase = null;
      cameraTargetZoom = cameraZoom;
      event.preventDefault();
      return;
    }
    if (event.key === "-" || event.key === "_") {
      cameraZoom = Math.max(0.4, cameraZoom / 1.12);
      cameraUserControlled = true;
      cameraTransitionPhase = null;
      cameraTargetZoom = cameraZoom;
      event.preventDefault();
      return;
    }
    if (event.code === "Space") {
      if (!event.repeat) {
        jumpQueued = true;
        jumpBufferTime = 0.16;
      }
      event.preventDefault();
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp"].includes(event.key)) event.preventDefault();
    if (event.key === "ArrowLeft") held.left = true;
    if (event.key === "ArrowRight") held.right = true;
    if (event.key.toLowerCase() === "a") panKeys.left = true;
    if (event.key.toLowerCase() === "d") panKeys.right = true;
    if (event.key.toLowerCase() === "w") panKeys.up = true;
    if (event.key.toLowerCase() === "s") panKeys.down = true;
    if (event.key === "Enter") fire();
  });
  window.addEventListener("keyup", event => {
    if (event.code === "Space") { jumpQueued = false; return; }
    if (event.key === "ArrowLeft") held.left = false;
    if (event.key === "ArrowRight") held.right = false;
    if (event.key.toLowerCase() === "a") panKeys.left = false;
    if (event.key.toLowerCase() === "d") panKeys.right = false;
    if (event.key.toLowerCase() === "w") panKeys.up = false;
    if (event.key.toLowerCase() === "s") panKeys.down = false;
  });
  window.addEventListener("blur", () => {
    held = { left: false, right: false, jump: false };
    jumpQueued = false;
    panKeys = { left: false, right: false, up: false, down: false };
    cameraPanPointer = null;
    cameraPanLast = null;
    cameraPointers.clear();
    touchGesture = null;
    pullbackPointer = null;
    pullbackOrigin = null;
    tapMoveDirection = 0;
    tapMoveRemaining = 0;
  });
  document.addEventListener("selectstart", event => {
    if (event.target.closest?.(".touch-control")) event.preventDefault();
  });
  document.addEventListener("contextmenu", event => {
    if (event.target.closest?.(".touch-control")) event.preventDefault();
  });
  window.addEventListener("resize", resize);

  resize();
  setAimLabels();
  seed = randomSeed();
  createWorld();
  openDraft();
  requestAnimationFrame(frame);
})();
