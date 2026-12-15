// ==UserScript==
// @name         GeoFS-MXWL-Military for 4.0 (DCS Multiplayer Combat)
// @namespace    https://geo-fs.com/
// @version      0.0.11
// @description  Military addon for GeoFS with DCS HUD/BVR physics and real PvP multiplayer missile, RWR, and flare/chaff sync
// @author       (original source code from mxwl-mesh (MaxwellTheCat, mxwl-mesh-glb(or mxwl-mesh.glb)) modified by Isroil (github: https://github.com/ismailovisroilzhon-aloliz)
// @match        https://www.geo-fs.com/geofs.php*
// @match        https://beta.geo-fs.com/geofs.php*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  function waitForGeofs(cb) {
    const t = setInterval(() => {
      if (
        window.geofs && geofs.aircraft && geofs.aircraft.instance &&
        geofs.api && geofs.api.viewer &&
        window.Cesium && Cesium.SceneTransforms &&
        window.ui && window.multiplayer && multiplayer.contrailEmitters
      ) { clearInterval(t); cb(); }
    }, 500);
  }

  waitForGeofs(init);

  function init() {
    console.log('%c[Missile Addon v10.0 DCS Multiplayer] Ready.', 'color:#6bff85;font-family:monospace');

    // =========================================================================
    //  USER CONTROLS CONFIGURATION - Edit keys or mouse buttons below!
    //  Keyboard keys:  Use exact key name (letters are case-insensitive)
    //                  Set any key/button to null to disable that binding.
    //  Mouse buttons:  0 = Left Click | 1 = Middle Click | 2 = Right Click
    //                  (LMB/RMB weapon bindings are null by default so GeoFS
    //                   mouse camera orbit, mouse flying & RMB zoom stay free!)
    //  Tip: Edit these if another GeoFS addon conflicts with a binding.
    // =========================================================================
    const CONTROLS = {
      armToggleKey:      'l',          // Toggle Master Arm & DCS HUD on/off
      fireGunKey:        'w',          // Hold W to fire 20mm machine gun continuously
      fireMissileKey:    'd',          // Single press D to launch active missile
      cycleWeaponKey:    'q',          // Q cycles missiles; Shift+Q toggles Gun Mode / Missile Mode
      deployFlaresKey:   null,         // Disabled by default (flares/CMS stay on MMB; Shift+C drops Chaff)
      deployChaffKey:    'c',          // Shift+C only: Deploy Chaff radar decoys (C alone stays camera)
      hudThemeKey:       'h',          // Shift+H only: Cycle HUD DAY / HI-CON / AMBER (H alone stays free)
      hudBrightnessKey:  'b',          // Shift+B only: Adjust HUD brightness (B alone stays brakes)
      acmModeKey:        'e',          // Shift+E only: Toggle BORE/VS (MSL) or STD/DGFT (Gun) (E alone stays engine)
      unlockKey:         'y',          // Unlock current target (when Armed)
      loadoutToggleKey:  'i',          // Open/Close Loadout Panel anytime (ground or mid-flight)
      radarHideAllKey:   'u',          // Completely Hide/Show entire Radar box
      rwrToggleKey:      '\\',         // Hide/Show Threat Scope (\ key; keeps , and . rudder free)
      radarToggleKey:    'Backspace',  // Collapse/Expand Radar screen (HID/SHW)

      fireMissileMouse:  null,         // Disabled so LMB camera orbit/flying works uninterrupted
      fireGunsMouse:     null,         // Disabled so RMB camera zoom works uninterrupted
      deployFlaresMouse: 1,            // Middle Mouse Click (1) - Deploy active Countermeasures (F+C/FLR/CHF)

      requireArmForGuns: true,         // Set false to fire guns even when Master Arm is off
      unlimitedGunAmmo:  false,        // Set true for unlimited 20mm rounds (default: 510 rounds, auto-rearms on ground)
      dragThresholdPx:   6,            // Max cursor move (px) if mouse firing is enabled

      // Real-Time PvP Combat Sync Relay (your live Render.com server URL)
      combatServerUrls: [
        'https://geofs-mxwl-military-for-4-0.onrender.com',
      ],
      combatRoom:        'global',     // Shared room name ('global' or set a custom string for private friend fights)

      // DCS Audio & Cockpit Voice Alerts (set false to mute any channel)
      enableIrGrowl:     true,         // Sidewinder IR seeker search/lock tone
      enableGunAudio:    true,         // M61A1 20mm rotary cannon sound
      enableRwrAudio:    true,         // ALR-56M RWR spike & new contact chirps
      enableVoiceAlerts: true,         // "Pull up", "Over G", "Warning", "Splash one"
    };

    // -- Cesium & Canvas Safety Helpers (prevent NaN / zero-vector crashes) -
    function isValidLLA(lat, lon, alt = 0) {
      return Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(alt) &&
        Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && Math.abs(alt) < 1e7;
    }

    function isFiniteVec3(v) {
      return Boolean(v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z));
    }

    function safeNormalize(v, fx = 0, fy = 1, fz = 0) {
      if (!isFiniteVec3(v)) return new Cesium.Cartesian3(fx, fy, fz);
      const mag = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      if (!Number.isFinite(mag) || mag < 1e-6) return new Cesium.Cartesian3(fx, fy, fz);
      const nx = v.x / mag, ny = v.y / mag, nz = v.z / mag;
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
        return new Cesium.Cartesian3(fx, fy, fz);
      }
      return new Cesium.Cartesian3(nx, ny, nz);
    }

    function isAlivePrimitive(p) {
      return Boolean(p && (!p.isDestroyed || !p.isDestroyed()));
    }

    const BASE = 'https://raw.githubusercontent.com/mxwl-mesh-glb/MXWL-ASSETS/main/';

    function lodUrls(name) {
      return [
        `${BASE}${name}.glb`,
        `${BASE}${name}-LOD1.glb`,
        `${BASE}${name}-LOD2.glb`,
        `${BASE}${name}-LOD3.glb`,
        `${BASE}${name}-LOD4.glb`,
      ];
    }

    // -- Missile definitions (DCS kinematics, seeker, loft & Pitbull specs) -
    const MISSILE_DEFS = [
      { name: 'AIM-9',   counter: 'flares', seeker: 'IR',   fox: 2, maxMach: 2.5, burnSec: 5.2,  maxG: 35, maxRangeM: 18520, rTrM: 6500,  rMinM: 500,  loft: false, pitbullM: 0,     offBoresightDeg: 40, lod: lodUrls('AIM-9')   },
      { name: 'AIM-9C',  counter: 'chaff',  seeker: 'SARH', fox: 1, maxMach: 2.6, burnSec: 5.5,  maxG: 26, maxRangeM: 24000, rTrM: 8200,  rMinM: 700,  loft: false, pitbullM: 0,     offBoresightDeg: 18, lod: lodUrls('AIM-9C')  },
      { name: 'AIM-120', counter: 'chaff',  seeker: 'ARH',  fox: 3, maxMach: 4.0, burnSec: 8.5,  maxG: 38, maxRangeM: 50000, rTrM: 19500, rMinM: 1100, loft: true,  pitbullM: 15000, offBoresightDeg: 25, lod: lodUrls('AIM-120') },
      { name: 'R-27EA',  counter: 'chaff',  seeker: 'ARH',  fox: 3, maxMach: 4.5, burnSec: 9.5,  maxG: 32, maxRangeM: 50000, rTrM: 21000, rMinM: 1200, loft: true,  pitbullM: 15500, offBoresightDeg: 22, lod: lodUrls('R-27EA')  },
      { name: 'R-27R',   counter: 'chaff',  seeker: 'SARH', fox: 1, maxMach: 4.2, burnSec: 8.0,  maxG: 28, maxRangeM: 42000, rTrM: 15500, rMinM: 1100, loft: true,  pitbullM: 0,     offBoresightDeg: 18, lod: lodUrls('R-27R')   },
      { name: 'R-27T',   counter: 'flares', seeker: 'IR',   fox: 2, maxMach: 4.0, burnSec: 7.5,  maxG: 28, maxRangeM: 36000, rTrM: 13500, rMinM: 900,  loft: false, pitbullM: 0,     offBoresightDeg: 35, lod: lodUrls('R-27T')   },
      { name: 'R-33',    counter: 'chaff',  seeker: 'SARH', fox: 1, maxMach: 4.5, burnSec: 11.0, maxG: 20, maxRangeM: 50000, rTrM: 22000, rMinM: 1500, loft: true,  pitbullM: 0,     offBoresightDeg: 14, lod: lodUrls('R-33')    },
      { name: 'R-73',    counter: 'flares', seeker: 'IR',   fox: 2, maxMach: 2.6, burnSec: 5.5,  maxG: 42, maxRangeM: 22000, rTrM: 8200,  rMinM: 350,  loft: false, pitbullM: 0,     offBoresightDeg: 55, lod: lodUrls('R-73')    },
      { name: 'R-77',    counter: 'chaff',  seeker: 'ARH',  fox: 3, maxMach: 4.0, burnSec: 8.2,  maxG: 40, maxRangeM: 48000, rTrM: 18500, rMinM: 1000, loft: true,  pitbullM: 15000, offBoresightDeg: 28, lod: lodUrls('R-77')    },
    ];

    // LOD distance thresholds (metres from camera)
    const LOD_DISTS = [150, 400, 1000, 3000];
    const LOD_PERF_CAP = 50;

    // -- Aircraft hardpoint configs ----------------------------------------
    const AIRCRAFT_HARDPOINTS = {
      '18': { // Su-35
        maxMissiles: 14, maxTypes: 3,
        slots: [
          { r:  2.8, f: -1,   u: 0,    hasPylon: true  },
          { r:  4.0, f: -2,   u: 0,    hasPylon: true  },
          { r:  5.2, f: -2.5, u: 0,    hasPylon: true  },
          { r: -2.8, f: -1,   u: 0,    hasPylon: true  },
          { r: -4.0, f: -2,   u: 0,    hasPylon: true  },
          { r: -5.2, f: -2.5, u: 0,    hasPylon: true  },
          { r:  7.2, f: -2.0, u: 0,    hasPylon: false },
          { r: -7.2, f: -2.0, u: 0,    hasPylon: false },
          { r:  1.2, f:  0,   u: -1,   hasPylon: false },
          { r: -1.2, f:  0,   u: -1,   hasPylon: false },
          { r:  1.2, f: -5,   u: -1,   hasPylon: false },
          { r: -1.2, f: -5,   u: -1,   hasPylon: false },
          { r:  0.4, f:  1,   u: -0.5, hasPylon: false },
          { r: -0.4, f:  1,   u: -0.5, hasPylon: false },
        ],
      },
      '7': { // F-16
        maxMissiles: 6, maxTypes: 3,
        slots: [
          { r:  2.5, f: -0.5, u: -0.2, hasPylon: true  },
          { r:  4.0, f: -2,   u: -0.2, hasPylon: true  },
          { r: -2.5, f: -0.5, u: -0.2, hasPylon: true  },
          { r: -4.0, f: -2,   u: -0.2, hasPylon: true  },
          { r:  5.3, f: -2,   u: 0,    hasPylon: false },
          { r: -5.3, f: -2,   u: 0,    hasPylon: false },
        ],
      },
      '27': { // F/A-18
        maxMissiles: 8, maxTypes: 3,
        slots: [
          { r:  2.5, f: -1,   u: -0.5,  hasPylon: true  },
          { r:  4.2, f: -1.5, u: -0.5,  hasPylon: true  },
          { r:  5.8, f: -2,   u: -0.5,  hasPylon: true  },
          { r: -2.5, f: -1,   u: -0.5,  hasPylon: true  },
          { r: -4.2, f: -1.5, u: -0.5,  hasPylon: true  },
          { r: -5.8, f: -2,   u: -0.5,  hasPylon: true  },
          { r:  6.9, f: -2.5, u: -0.25, hasPylon: false },
          { r: -6.9, f: -2.5, u: -0.25, hasPylon: false },
        ],
      },
      '29': { // Rafale
        maxMissiles: 6, maxTypes: 3,
        slots: [
          { r:  2.2, f: -1.5, u: -0.5,  hasPylon: true  },
          { r:  3.8, f: -2,   u: -0.53, hasPylon: true  },
          { r: -2.2, f: -1.5, u: -0.5,  hasPylon: true  },
          { r: -3.8, f: -2,   u: -0.53, hasPylon: true  },
          { r:  5.1, f: -3,   u: -0.25, hasPylon: false },
          { r: -5.1, f: -3,   u: -0.25, hasPylon: false },
        ],
      },
    };

    // -- Loadout state (starts completely clean / default with 0 missiles) --
    let loadout = [];
    let activeSlotIdx = 0;

    // -- Constants ---------------------------------------------------------
    const RANGE_M       = 50000;
    const MISSILE_SPEED = 8000 * 1000 / 3600;
    const FIRE_COOLDOWN = 10000;
    const LOCK_PX       = 200;
    const NOSE_ACQ_DEG  = 10;   // ACM nose-cone auto-acquisition half-angle (deg)
    const RADAR_GIMBAL_DEG = 65; // Max off-nose gimbal angle before HUD auto-lock drops

    // -- State -------------------------------------------------------------
    const WEAPON_MODES    = ['missile', 'gun', 'dogfight']; // Mode 1: MSL | Mode 2: STD GUN | Mode 3: DGFT V-GUN
    const HUD_BRIGHTNESS_STEPS = [0.45, 0.65, 0.85, 1.0, 1.15];
    const GUN_MAX_AMMO    = 510;       // M61A1 20mm Vulcan drum capacity
    const GUN_ROUNDS_PER_SEC = 30;     // Realistic visual burst consumption rate

    let armed             = false;
    let weaponMode        = 'missile'; // 'missile' | 'gun' | 'dogfight' (cycled via Shift+Q)
    let hudThemeIdx       = 0;         // 0: DAY, 1: HI-CON, 2: AMBER (toggled via Shift+H / FCR)
    let hudBrightnessIdx  = 3;         // 0..4 -> 45%..115% (default 100%, toggled via Shift+B / FCR)
    let hudBrightness     = HUD_BRIGHTNESS_STEPS[hudBrightnessIdx];
    let acmMode           = 'BORE';    // 'BORE' (10 deg cone) | 'VS' (Vertical Scan dogfight bar)
    let gunAmmoRemaining  = GUN_MAX_AMMO;
    let gunAmmoFloat      = GUN_MAX_AMMO;
    let lowAmmoNotified   = false;
    const CMS_MODES       = ['F+C', 'FLR', 'CHF'];
    let cmsModeIdx        = 0;         // 0: Flares+Chaff, 1: Flares only, 2: Chaff only
    let lastFlareSpoofTs  = 0;
    let lastChaffSpoofTs  = 0;
    let rwrThreatAlert    = null;      // Real inbound Fox 1/2/3 or real radar lock threat alert ONLY
    let lockedPlayer      = null;
    let activeMissile     = null;
    let scanRAF           = null;
    let nosePos           = { x: window.innerWidth / 2, y: window.innerHeight * 0.45 };
    let lastFireTime      = 0;
    let lastLockDistM     = null;
    let lastLockSampleTs  = 0;
    let smoothedClosureKt = 0;
    let prevOwnLLA        = null;
    let prevOwnTs         = 0;
    let smoothedDriftDeg  = 0;
    const activeFlights   = []; // in-flight missiles for HUD TOF / Pitbull readout
    const tgtKinematics   = {}; // 3D ECEF velocity tracker per target ID
    const gunTargetHits   = {}; // 20mm air-to-air hit accumulation per target ID
    let lastGunHitFlashTs = 0;  // HUD X hit flash timestamp

    // -- Real PvP Multiplayer Combat Relay (WebSocket + HTTP Fallback) -----
    const myPilotId = 'pilot_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    const combatRoom = String(window.__MXWL_COMBAT_ROOM || CONTROLS.combatRoom || 'global').replace(/[^a-zA-Z0-9_-]/g, '') || 'global';
    const combatUrls = (() => {
      const list = [];
      if (window.__MXWL_COMBAT_URL) list.push(String(window.__MXWL_COMBAT_URL).replace(/\/+$/, ''));
      if (Array.isArray(CONTROLS.combatServerUrls)) {
        CONTROLS.combatServerUrls.forEach(u => {
          if (u) {
            const clean = String(u).replace(/\/+$/, '');
            if (!list.includes(clean)) list.push(clean);
          }
        });
      }
      return list;
    })();
    let combatUrlIdx = 0;
    let combatWs = null;
    let combatLinkOnline = false;
    let combatTransport = 'INIT';
    let combatOnlineCount = 1;
    let combatHttpPollTimer = null;
    let combatLastSeq = 0;
    let lastRadarLockEmitTs = 0;

    // Real threat & remote combat registries (NO fake alerts)
    const remoteRadarLocks    = new Map(); // shooterKey -> { shooterId, shooterCallsign, shooterLLA, fox, seeker, expiresAt }
    const remoteInboundMissiles = new Map(); // missileId -> { missileId, shooterId, shooterCallsign, missileName, fox, seeker, counter, lla, distM, etaSec, isPitbull, spoofed, updatedAt }
    const remoteMissileVisuals = new Map(); // missileId -> { curPos, anchor, entity, emitter, fox, updatedAt }
    const targetCmsState      = new Map(); // id/UPPER_CS -> { lastFlareTs, lastChaffTs, lla }

    function getOwnPilotMeta() {
      const ac = window.geofs && geofs.aircraft && geofs.aircraft.instance;
      const llaArr = ac && ac.llaLocation;
      const lla = (llaArr && isValidLLA(llaArr[0], llaArr[1], llaArr[2]))
        ? { lat: llaArr[0], lon: llaArr[1], altMeters: llaArr[2] }
        : null;
      const geoId = (window.multiplayer && multiplayer.myId != null)
        ? String(multiplayer.myId)
        : (window.geofs && geofs.userRecord && geofs.userRecord.id != null ? String(geofs.userRecord.id) : '');
      const uid = (window.geofs && geofs.userRecord && geofs.userRecord.uid != null)
        ? String(geofs.userRecord.uid)
        : '';
      const callsign = (
        (window.geofs && geofs.userRecord && geofs.userRecord.callsign) ||
        (window.multiplayer && multiplayer.myCallsign) ||
        (ac && ac.callsign) ||
        'PILOT'
      ).toString().trim().slice(0, 28) || 'PILOT';
      return { pilotId: myPilotId, geoId, uid, callsign, room: combatRoom, lla };
    }

    function getTargetNetMeta(tgt) {
      if (!tgt) return { targetId: '', targetUid: '', targetCallsign: '', targetLLA: null };
      const u = window.multiplayer && multiplayer.users && multiplayer.users[tgt.id];
      const targetUid = u && u.uid != null ? String(u.uid) : '';
      const targetCallsign = String((u && (u.cs || u.callsign)) || tgt.callsign || '').trim().slice(0, 28);
      const targetLLA = getLivePosition(tgt.id) || getPlayerLLA(tgt.marker, tgt.id);
      return {
        targetId: tgt.id != null ? String(tgt.id) : '',
        targetUid,
        targetCallsign,
        targetLLA: targetLLA ? { lat: targetLLA.lat, lon: targetLLA.lon, altMeters: targetLLA.altMeters } : null,
      };
    }

    function isEventTargetingMe(evt) {
      if (!evt) return false;
      if (evt.pilotId === myPilotId || evt.shooterId === myPilotId) return false;
      const me = getOwnPilotMeta();
      if (evt.targetId && me.geoId && String(evt.targetId) === me.geoId) return true;
      if (evt.targetUid && me.uid && String(evt.targetUid) === me.uid) return true;
      if (evt.targetCallsign && me.callsign &&
          String(evt.targetCallsign).trim().toUpperCase() === me.callsign.toUpperCase()) {
        if (!evt.targetLLA || !me.lla) return true;
        return haversineM(me.lla.lat, me.lla.lon, evt.targetLLA.lat, evt.targetLLA.lon) < 15000;
      }
      return false;
    }

    function recordTargetCms(key, kind, lla) {
      if (!key) return;
      const now = Date.now();
      const prev = targetCmsState.get(key) || { lastFlareTs: 0, lastChaffTs: 0, lla: null };
      if (kind === 'flares' || kind === 'both') prev.lastFlareTs = now;
      if (kind === 'chaff' || kind === 'both') prev.lastChaffTs = now;
      if (lla) prev.lla = lla;
      targetCmsState.set(key, prev);
    }

    function getTargetCmsRecord(target) {
      if (!target) return null;
      const byId = target.id ? targetCmsState.get(String(target.id)) : null;
      const byCs = target.callsign ? targetCmsState.get(String(target.callsign).trim().toUpperCase()) : null;
      if (!byId && !byCs) return null;
      if (byId && !byCs) return byId;
      if (byCs && !byId) return byCs;
      return {
        lastFlareTs: Math.max(byId.lastFlareTs || 0, byCs.lastFlareTs || 0),
        lastChaffTs: Math.max(byId.lastChaffTs || 0, byCs.lastChaffTs || 0),
        lla: byId.lla || byCs.lla,
      };
    }

    function cleanupRemoteMissileVisual(missileId) {
      const rec = remoteMissileVisuals.get(missileId);
      if (!rec) return;
      remoteMissileVisuals.delete(missileId);
      const viewer = window.geofs && geofs.api && geofs.api.viewer;
      if (rec.entity && viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) {
        try { viewer.entities.remove(rec.entity); } catch (e) {}
      }
      if (rec.emitter) {
        try { rec.emitter.rate = 0; } catch (e) {}
        const em = rec.emitter;
        setTimeout(() => { try { em.destroy(); } catch (e) {} }, 6000);
      }
    }

    function updateRemoteMissileVisual(evt) {
      try {
        if (!evt || !evt.missileId || !evt.lla || !isValidLLA(evt.lla[0], evt.lla[1], evt.lla[2])) return;
        const viewer = window.geofs && geofs.api && geofs.api.viewer;
        if (!viewer || (viewer.isDestroyed && viewer.isDestroyed())) return;
        const world = Cesium.Cartesian3.fromDegrees(evt.lla[1], evt.lla[0], evt.lla[2]);
        if (!isFiniteVec3(world)) return;

        let rec = remoteMissileVisuals.get(evt.missileId);
        if (!rec) {
          const anchor = { lla: [evt.lla[0], evt.lla[1], evt.lla[2], 0, 0, 0] };
          const curPos = world.clone();
          let emitter = null;
          try {
            if (geofs.fx && geofs.fx.ParticleEmitter && multiplayer.contrailEmitters && multiplayer.contrailEmitters[1]) {
              emitter = new geofs.fx.ParticleEmitter(Object.assign({},
                multiplayer.contrailEmitters[1], {
                  anchor, duration: 60000, rate: 0.06, life: 7000,
                  size: [7, 20], startOpacity: 0.95, endOpacity: 0.0,
                }
              ));
            }
          } catch (e) { emitter = null; }
          let entity = null;
          try {
            entity = viewer.entities.add({
              position: new Cesium.CallbackProperty(() => rec ? rec.curPos : curPos, false),
              point: {
                pixelSize: 8,
                color: Cesium.Color.fromCssColorString(evt.fox === 2 ? '#ffaa44' : '#ff5555'),
                outlineColor: Cesium.Color.WHITE,
                outlineWidth: 2,
                disableDepthTestDistance: 0,
              },
            });
          } catch (e) { entity = null; }
          rec = { curPos, anchor, entity, emitter, fox: evt.fox || 3, updatedAt: Date.now() };
          remoteMissileVisuals.set(evt.missileId, rec);
        } else {
          rec.curPos = world.clone();
          rec.anchor.lla[0] = evt.lla[0];
          rec.anchor.lla[1] = evt.lla[1];
          rec.anchor.lla[2] = evt.lla[2];
          rec.updatedAt = Date.now();
        }
      } catch (e) {}
    }

    function spawnRemoteCmsVisual(lla, kind) {
      try {
        if (!lla || !isValidLLA(lla.lat, lla.lon, lla.altMeters)) return;
        const viewer = window.geofs && geofs.api && geofs.api.viewer;
        if (!viewer || (viewer.isDestroyed && viewer.isDestroyed())) return;
        const isChaff = kind === 'chaff';
        const pos = Cesium.Cartesian3.fromDegrees(lla.lon, lla.lat, lla.altMeters);
        if (!isFiniteVec3(pos)) return;
        const ent = viewer.entities.add({
          position: pos,
          point: {
            pixelSize: isChaff ? 10 : 11,
            color: Cesium.Color.fromCssColorString(isChaff ? '#d8ecff' : '#ffe680'),
            outlineColor: Cesium.Color.fromCssColorString(isChaff ? '#66aaff' : '#ff8800'),
            outlineWidth: 2,
            disableDepthTestDistance: 0,
          },
        });
        setTimeout(() => {
          try {
            if (viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) viewer.entities.remove(ent);
          } catch (e) {}
        }, 2000);
      } catch (e) {}
    }

    function updateMpFooterBadge() {
      const el = document.getElementById('rdr-mp');
      if (!el) return;
      if (combatLinkOnline) {
        el.textContent = `MP ${combatTransport} (${combatOnlineCount})`;
        el.style.color = '#6bff85';
      } else {
        el.textContent = 'MP LOCAL';
        el.style.color = '#ffcc44';
      }
    }

    function emitCombatEvent(payload) {
      const baseUrl = combatUrls[combatUrlIdx];
      if (!baseUrl || !payload || !payload.type) return;
      const me = getOwnPilotMeta();
      const fullPayload = Object.assign({
        pilotId: me.pilotId,
        geoId: me.geoId,
        uid: me.uid,
        callsign: me.callsign,
        room: combatRoom,
      }, payload);

      if (combatWs && combatWs.readyState === WebSocket.OPEN) {
        try {
          combatWs.send(JSON.stringify(fullPayload));
          return;
        } catch (e) {}
      }
      try {
        fetch(`${baseUrl}/api/combat/event`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fullPayload),
          mode: 'cors',
        }).then(r => r.ok ? r.json() : null).then(data => {
          if (data && data.ok) {
            combatLinkOnline = true;
            if (combatTransport === 'INIT') combatTransport = 'HTTP';
            if (Number.isFinite(data.onlineCount)) combatOnlineCount = data.onlineCount;
            updateMpFooterBadge();
          }
        }).catch(() => {});
      } catch (e) {}
    }

    function handleIncomingCombatEvent(evt) {
      if (!evt || typeof evt !== 'object') return;
      if (evt.seq && evt.seq > combatLastSeq) combatLastSeq = evt.seq;
      if (evt.onlineCount && Number.isFinite(evt.onlineCount)) {
        combatOnlineCount = evt.onlineCount;
        updateMpFooterBadge();
      }
      if (evt.type === 'sync_ack') {
        combatLinkOnline = true;
        updateMpFooterBadge();
        return;
      }
      if (evt.pilotId === myPilotId || evt.shooterId === myPilotId) return;

      const now = Date.now();
      if (evt.type === 'radar_lock') {
        if (isEventTargetingMe(evt) && evt.seeker !== 'IR') {
          const sKey = String(evt.shooterId || evt.pilotId || evt.shooterCallsign || 'unknown');
          remoteRadarLocks.set(sKey, {
            shooterId: evt.shooterId || evt.pilotId || '',
            shooterCallsign: evt.shooterCallsign || evt.callsign || 'HOSTILE',
            shooterLLA: evt.shooterLLA || null,
            fox: evt.fox || 3,
            seeker: evt.seeker || 'ARH',
            expiresAt: now + 6500,
          });
          if (armed && !rwrContainerHidden) playRwrChirp('lock');
        }
        return;
      }

      if (evt.type === 'radar_unlock') {
        const sKey = String(evt.shooterId || evt.pilotId || evt.shooterCallsign || 'unknown');
        remoteRadarLocks.delete(sKey);
        return;
      }

      if (evt.type === 'cms_deploy') {
        const kind = evt.kind === 'flares' ? 'flares' : evt.kind === 'chaff' ? 'chaff' : 'both';
        if (evt.geoId) recordTargetCms(String(evt.geoId), kind, evt.lla);
        if (evt.callsign) recordTargetCms(String(evt.callsign).trim().toUpperCase(), kind, evt.lla);
        spawnRemoteCmsVisual(evt.lla, kind === 'both' ? 'flares' : kind);
        return;
      }

      if (evt.type === 'missile_launch' || evt.type === 'missile_update') {
        updateRemoteMissileVisual(evt);
        if (isEventTargetingMe(evt)) {
          const me = getOwnPilotMeta();
          let distM = Number.isFinite(evt.distM) ? evt.distM : 0;
          if (me.lla && evt.lla && isValidLLA(evt.lla[0], evt.lla[1], evt.lla[2])) {
            const d2 = haversineM(me.lla.lat, me.lla.lon, evt.lla[0], evt.lla[1]);
            const dz = (evt.lla[2] || 0) - me.lla.altMeters;
            distM = Math.hypot(d2, dz);
          }
          const isNewLaunch = !remoteInboundMissiles.has(evt.missileId);
          remoteInboundMissiles.set(evt.missileId, {
            missileId: evt.missileId,
            shooterId: evt.shooterId || evt.pilotId || '',
            shooterCallsign: evt.shooterCallsign || evt.callsign || 'HOSTILE',
            missileName: evt.missileName || 'MSL',
            fox: Number(evt.fox) || (evt.seeker === 'IR' ? 2 : 3),
            seeker: evt.seeker || 'ARH',
            counter: evt.counter || (evt.seeker === 'IR' ? 'flares' : 'chaff'),
            lla: evt.lla || null,
            distM,
            etaSec: Number.isFinite(evt.etaSec) ? evt.etaSec : Math.max(1, Math.round(distM / 750)),
            isPitbull: Boolean(evt.isPitbull),
            spoofed: Boolean(evt.spoofed),
            updatedAt: now,
          });
          if (isNewLaunch) {
            const fx = Number(evt.fox) || 3;
            const recCmd = fx === 2 ? 'POP FLARES!' : 'POP CHAFF!';
            showNotif(`FOX ${fx} INBOUND (${evt.missileName || 'MSL'}) - ${recCmd}`, fx === 2 ? '#ffcc44' : '#ff5555', 'inbound_fox');
            if (!rwrContainerHidden) playRwrChirp('lock');
            speakBetty('Missile launch', 3500);
          }
        }
        return;
      }

      if (evt.type === 'missile_result') {
        cleanupRemoteMissileVisual(evt.missileId);
        const wasTargetingMe = remoteInboundMissiles.delete(evt.missileId) || isEventTargetingMe(evt);
        if (wasTargetingMe) {
          const mName = evt.missileName || 'MISSILE';
          if (evt.outcome === 'SPOOFED_FLARES') {
            showNotif(`DEFEATED ${mName} WITH FLARES!`, '#6bff85', 'defeated');
          } else if (evt.outcome === 'SPOOFED_CHAFF') {
            showNotif(`DEFEATED ${mName} WITH CHAFF!`, '#99ddff', 'defeated');
          } else if (evt.outcome === 'HIT') {
            const me = getOwnPilotMeta();
            if (me.lla) spawnExplosion(me.lla.lat, me.lla.lon, me.lla.altMeters);
            showTargetDestroyed(`HIT BY ${evt.shooterCallsign || 'HOSTILE'} (${mName} FOX ${evt.fox || 3})`);
            speakBetty('Warning', 2500);
          } else {
            showNotif(`EVADED ${mName} (${evt.outcome || 'MISSED'})`, '#6bff85', 'defeated');
          }
        }
        return;
      }

      if (evt.type === 'gun_hit' && isEventTargetingMe(evt)) {
        const me = getOwnPilotMeta();
        if (evt.isKill) {
          if (me.lla) spawnExplosion(me.lla.lat, me.lla.lon, me.lla.altMeters);
          showTargetDestroyed(`SHOT DOWN BY ${evt.shooterCallsign || 'HOSTILE'} (20MM)`);
          speakBetty('Warning', 2500);
        } else {
          playGunHitSound();
          showNotif(`20MM HIT FROM ${evt.shooterCallsign || 'HOSTILE'}`, '#ff8844', 'gun_hit_me');
        }
      }
    }

    function startHttpCombatPolling() {
      if (combatHttpPollTimer) return;
      combatHttpPollTimer = setInterval(() => {
        if (combatWs && combatWs.readyState === WebSocket.OPEN) return;
        const baseUrl = combatUrls[combatUrlIdx];
        if (!baseUrl) return;
        const qs = `room=${encodeURIComponent(combatRoom)}&pilotId=${encodeURIComponent(myPilotId)}&since=${combatLastSeq}`;
        fetch(`${baseUrl}/api/combat/poll?${qs}`, { mode: 'cors' })
          .then(r => r.ok ? r.json() : null)
          .then(data => {
            if (!data || !data.ok) return;
            combatLinkOnline = true;
            combatTransport = 'HTTP';
            if (Number.isFinite(data.onlineCount)) combatOnlineCount = data.onlineCount;
            if (data.seq && data.seq > combatLastSeq && (!data.events || data.events.length === 0)) {
              combatLastSeq = data.seq;
            }
            if (Array.isArray(data.events)) {
              data.events.forEach(handleIncomingCombatEvent);
            }
            updateMpFooterBadge();
          })
          .catch(() => {
            if (!combatWs || combatWs.readyState !== WebSocket.OPEN) {
              combatLinkOnline = false;
              updateMpFooterBadge();
              if (combatUrls.length > 1) combatUrlIdx = (combatUrlIdx + 1) % combatUrls.length;
            }
          });
      }, 650);
    }

    function connectCombatRelay() {
      if (combatUrls.length === 0) return;
      const baseUrl = combatUrls[combatUrlIdx];
      const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws/combat';
      try {
        const ws = new WebSocket(wsUrl);
        combatWs = ws;
        ws.onopen = () => {
          combatLinkOnline = true;
          combatTransport = 'WS';
          const me = getOwnPilotMeta();
          ws.send(JSON.stringify({ type: 'register', ...me }));
          updateMpFooterBadge();
        };
        ws.onmessage = (msgEvent) => {
          try {
            const evt = JSON.parse(msgEvent.data);
            handleIncomingCombatEvent(evt);
          } catch (e) {}
        };
        ws.onerror = () => {
          try { ws.close(); } catch (e) {}
        };
        ws.onclose = () => {
          if (combatWs === ws) combatWs = null;
          combatLinkOnline = false;
          updateMpFooterBadge();
          startHttpCombatPolling();
          if (combatUrls.length > 1) combatUrlIdx = (combatUrlIdx + 1) % combatUrls.length;
          setTimeout(connectCombatRelay, 4000);
        };
      } catch (e) {
        startHttpCombatPolling();
      }
    }

    setInterval(() => {
      emitCombatEvent({ type: 'heartbeat' });
      const now = Date.now();
      remoteRadarLocks.forEach((v, k) => { if (now > v.expiresAt) remoteRadarLocks.delete(k); });
      remoteInboundMissiles.forEach((v, k) => {
        if (now - v.updatedAt > 12000) {
          remoteInboundMissiles.delete(k);
          cleanupRemoteMissileVisual(k);
        }
      });
      remoteMissileVisuals.forEach((v, k) => {
        if (now - v.updatedAt > 12000) cleanupRemoteMissileVisual(k);
      });
    }, 6000);
    connectCombatRelay();

    function getSpeedOfSoundMps(altMeters) {
      const altK = Math.max(0, Math.min(20000, altMeters || 0)) / 1000;
      const tempK = altK <= 11 ? 288.15 - 6.5 * altK : 216.65;
      return Math.sqrt(1.4 * 287.05 * tempK);
    }

    function computeDynamicDlz(missileDef, myLLA, ownMach, tLLA, closureKt) {
      const def = missileDef || {
        maxRangeM: RANGE_M, rTrM: 18500, rMinM: 1000, maxMach: 3.5, seeker: 'ARH', fox: 3, pitbullM: 15000,
      };
      const altM = Math.max(0, (myLLA && myLLA[2]) || 0);
      const tAltM = Math.max(0, (tLLA && tLLA.altMeters) || altM);
      // Thin air at high altitude drastically boosts BVR reach; low altitude increases drag
      const altFactor = 0.78 + Math.min(0.55, (altM / 12000) * 0.48) + Math.max(-0.14, Math.min(0.18, (altM - tAltM) / 14000));
      const machFactor = 0.82 + Math.min(0.45, Math.max(0, ownMach || 0) * 0.34);

      // Estimate target aspect: HOT (flying toward ownship) adds reach; COLD (running away) cuts reach
      let aspectTag = 'FLK';
      let aspectMultMax = 1.0;
      let aspectMultNe  = 1.0;
      if (tLLA && myLLA) {
        const brgToTgt = calcBearingDeg(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon);
        let tHdg = null;
        const u = lockedPlayer && multiplayer.users && multiplayer.users[lockedPlayer.id];
        if (u && u.htr && u.htr[0] != null) tHdg = u.htr[0];
        else if (lockedPlayer && typeof trackVelCache !== 'undefined' && trackVelCache[lockedPlayer.id] && trackVelCache[lockedPlayer.id].hdg != null) {
          tHdg = trackVelCache[lockedPlayer.id].hdg;
        }
        if (tHdg != null) {
          const diff = Math.abs((((tHdg - brgToTgt) + 540) % 360) - 180);
          if (diff > 125) {
            aspectTag = 'HOT';
            aspectMultMax = 1.24;
            aspectMultNe  = 1.15;
          } else if (diff < 55) {
            aspectTag = 'CLD';
            aspectMultMax = 0.68;
            aspectMultNe  = 0.70;
          }
        } else if (Number.isFinite(closureKt)) {
          if (closureKt > 450) { aspectTag = 'HOT'; aspectMultMax = 1.2; aspectMultNe = 1.12; }
          else if (closureKt < -80) { aspectTag = 'CLD'; aspectMultMax = 0.68; aspectMultNe = 0.72; }
        }
      }

      const rMaxM = Math.max(4000, Math.min(RANGE_M, (def.maxRangeM || 35000) * altFactor * machFactor * aspectMultMax));
      const rNeM  = Math.max(1800, Math.min(rMaxM * 0.82, (def.rTrM || 14000) * (0.85 + (altFactor - 0.8) * 0.45) * machFactor * aspectMultNe));
      const rMinM = Math.max(350, def.rMinM || 900);
      return { rMaxM, rNeM, rMinM, aspectTag };
    }

    function getFlatLoadout() {
      const flat = [];
      loadout.forEach(slot => { for (let i = 0; i < slot.count; i++) flat.push(slot); });
      return flat;
    }

    function getNextMissile() {
      if (loadout[activeSlotIdx] && loadout[activeSlotIdx].count > 0) return loadout[activeSlotIdx];
      for (const slot of loadout) { if (slot.count > 0) return slot; }
      return null;
    }

    function consumeMissile() {
      let slot = loadout[activeSlotIdx];
      if (!slot || slot.count === 0) slot = loadout.find(s => s.count > 0);
      if (!slot) return;
      slot.count--;

      for (let i = hpSlots.length - 1; i >= 0; i--) {
        if (hpSlots[i].missile && hpSlots[i].missile.name === slot.name) {
          hpSlots[i].missile = null;
          hpSlots[i].lods.forEach(m => { if (m) m.show = false; });
          break;
        }
      }
      if (slot.count === 0) {
        loadout = loadout.filter(s => s.count > 0);
        activeSlotIdx = loadout.length > 0 ? Math.min(activeSlotIdx, loadout.length - 1) : 0;
      }
    }

    function totalMissiles(list = loadout) {
      return list.reduce((s, slot) => s + slot.count, 0);
    }

    function clampLoadoutToConfig(cfg) {
      if (!cfg) return;
      let remaining = cfg.maxMissiles;
      const clamped = [];
      for (const slot of loadout) {
        if (clamped.length >= cfg.maxTypes || remaining <= 0) break;
        if (slot.count <= 0) continue;
        const take = Math.min(slot.count, remaining);
        clamped.push({ ...slot, count: take });
        remaining -= take;
      }
      loadout = clamped;
      if (loadout.length === 0) {
        activeSlotIdx = 0;
        activeMissile = null;
      } else {
        activeSlotIdx = Math.max(0, Math.min(activeSlotIdx, loadout.length - 1));
        activeMissile = loadout[activeSlotIdx];
      }
    }

    function cycleSlot(dir) {
      if (loadout.length === 0) return;
      activeSlotIdx = (activeSlotIdx + dir + loadout.length) % loadout.length;
      activeMissile = loadout[activeSlotIdx];
      showNotif(`SELECTED: ${activeMissile.name}`, '#33ff66', 'cycle_weapon');
      if (typeof updateIrGrowl === 'function') updateIrGrowl();
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
    }

    function isAnyGunMode(mode = weaponMode) {
      return mode === 'gun' || mode === 'dogfight';
    }

    function rearmGunAmmo(silent = false) {
      gunAmmoRemaining = GUN_MAX_AMMO;
      gunAmmoFloat = GUN_MAX_AMMO;
      lowAmmoNotified = false;
      if (!silent) showNotif(`20MM REARMED: ${GUN_MAX_AMMO} RDS`, '#83FF91');
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
    }

    function toggleWeaponMode() {
      const idx = WEAPON_MODES.indexOf(weaponMode);
      weaponMode = WEAPON_MODES[(idx + 1) % WEAPON_MODES.length];
      activeMissile = getNextMissile();
      if (typeof updateIrGrowl === 'function') updateIrGrowl();
      if (typeof syncFcrModeButtons === 'function') syncFcrModeButtons();
      const modeMsg = weaponMode === 'dogfight'
        ? `MODE 3: DOGFIGHT V-GUN (${CONTROLS.unlimitedGunAmmo ? 'INF' : gunAmmoRemaining} RDS)`
        : weaponMode === 'gun'
          ? `MODE 2: STANDARD 20MM GUN (${CONTROLS.unlimitedGunAmmo ? 'INF' : gunAmmoRemaining} RDS)`
          : `MODE 1: MISSILE (${activeMissile ? activeMissile.name : 'NONE'})`;
      showNotif(modeMsg, '#83FF91');
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
    }

    function cycleHudTheme() {
      hudThemeIdx = (hudThemeIdx + 1) % 3;
      const names = ['DAY', 'HI-CON', 'AMBER'];
      if (typeof syncFcrModeButtons === 'function') syncFcrModeButtons();
      showNotif(`HUD MODE: ${names[hudThemeIdx]}`, hudThemeIdx === 2 ? '#ffb84d' : '#83FF91');
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
    }

    function cycleHudBrightness() {
      hudBrightnessIdx = (hudBrightnessIdx + 1) % HUD_BRIGHTNESS_STEPS.length;
      hudBrightness = HUD_BRIGHTNESS_STEPS[hudBrightnessIdx];
      if (typeof syncFcrModeButtons === 'function') syncFcrModeButtons();
      showNotif(`HUD BRIGHTNESS: ${Math.round(hudBrightness * 100)}%`, '#83FF91');
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
    }

    function toggleAcmMode() {
      if (isAnyGunMode()) {
        weaponMode = weaponMode === 'dogfight' ? 'gun' : 'dogfight';
        showNotif(
          weaponMode === 'dogfight' ? 'MODE 3: DOGFIGHT V-GUN (TRI-FUNNEL)' : 'MODE 2: STANDARD 20MM GUN',
          '#83FF91'
        );
      } else {
        acmMode = acmMode === 'BORE' ? 'VS' : 'BORE';
        showNotif(
          acmMode === 'VS' ? 'ACM: VERTICAL SCAN (VS)' : 'ACM: BORESIGHT (BORE)',
          '#83FF91'
        );
      }
      if (typeof syncFcrModeButtons === 'function') syncFcrModeButtons();
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
    }

    function cycleCmsMode() {
      cmsModeIdx = (cmsModeIdx + 1) % CMS_MODES.length;
      if (typeof syncFcrModeButtons === 'function') syncFcrModeButtons();
      const labels = { 'F+C': 'FLARES + CHAFF', FLR: 'FLARES ONLY', CHF: 'CHAFF ONLY' };
      const cur = CMS_MODES[cmsModeIdx];
      showNotif(`CMS PROGRAM: ${labels[cur]}`, '#ffcc44');
    }

    // -- Hardpoint model system --------------------------------------------
    let hpSlots = [];
    let hpBuildGeneration = 0;
    let lastAircraftId = geofs.aircraft.instance.id;

    function getHPConfig() {
      return AIRCRAFT_HARDPOINTS[geofs.aircraft.instance.id] || null;
    }

    function createPylonPrimitive(gen, callback) {
      Cesium.Model.fromGltfAsync({
        url: 'https://raw.githubusercontent.com/mxwl-mesh-glb/MXWL-ASSETS/main/hardpoints.glb',
        minimumPixelSize: 32,
        maximumScale: 500,
        modelMatrix: Cesium.Matrix4.IDENTITY.clone(),
      }).then(model => {
        if (gen !== hpBuildGeneration || !isAlivePrimitive(model)) {
          try { if (isAlivePrimitive(model)) model.destroy?.(); } catch (e) {}
          callback(null);
          return;
        }
        geofs.api.viewer.scene.primitives.add(model);
        callback(model);
      }).catch(() => callback(null));
    }

    function rebuildHardpointModels() {
      const gen = ++hpBuildGeneration;

      hpSlots.forEach(slot => {
        slot.lods.forEach(m => { try { if (m) geofs.api.viewer.scene.primitives.remove(m); } catch (e) {} });
        if (slot.pylon) try { geofs.api.viewer.scene.primitives.remove(slot.pylon); } catch (e) {}
      });
      hpSlots = [];

      const cfg = getHPConfig();
      if (!cfg) return;

      const flat = getFlatLoadout();

      cfg.slots.forEach((slotCfg, i) => {
        const missile = flat[i] || null;
        const slotObj = { lods: [], pylon: null, missile, cfg: slotCfg, activeLod: -1 };

        // Only attach pylons when missiles are loaded; 0 missiles = clean / missile-free airframe
        if (slotCfg.hasPylon && flat.length > 0) {
          createPylonPrimitive(gen, model => { slotObj.pylon = model; });
        }
        if (missile && missile.lod) {
          missile.lod.forEach((url, li) => {
            Cesium.Model.fromGltfAsync({
              url,
              minimumPixelSize: 32,
              maximumScale: 500,
              modelMatrix: Cesium.Matrix4.IDENTITY.clone(),
            }).then(model => {
              if (gen !== hpBuildGeneration || !isAlivePrimitive(model)) {
                try { if (isAlivePrimitive(model)) model.destroy?.(); } catch (e) {}
                return;
              }
              model.show = false;
              geofs.api.viewer.scene.primitives.add(model);
              slotObj.lods[li] = model;
            }).catch(() => {});
          });
        }

        hpSlots[i] = slotObj;
      });
    }

    clampLoadoutToConfig(getHPConfig());

    // -- Frame callback - Aircraft swap + LOD + Hardpoint position update --
    geofs.api.addFrameCallback(function () {
      try {
        const ac = geofs.aircraft && geofs.aircraft.instance;
        if (!ac) return;

        if (ac.id !== lastAircraftId) {
          lastAircraftId = ac.id;
          const nextCfg = getHPConfig();
          if (nextCfg) clampLoadoutToConfig(nextCfg);
          rebuildHardpointModels();
          if (armPanel && armPanel.style.display === 'block') {
            armPanel.style.display = 'none';
          }
          if (armed) {
            suppressGeofsBuiltinHud(true);
            setTimeout(() => { if (armed) suppressGeofsBuiltinHud(true); }, 350);
          }
        }

        const cfg = getHPConfig();
        if (!cfg || !ac.object3d || !ac.object3d.worldRotation || !ac.llaLocation) return;

        const lla = ac.llaLocation;
        if (!isValidLLA(lla[0], lla[1], lla[2])) return;
        const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
        if (!isFiniteVec3(origin)) return;
        const enuToEcef = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
        const wr = ac.object3d.worldRotation;
        if (!wr || !wr[0] || !wr[1] || !wr[2]) return;

        const rE = safeNormalize(Cesium.Matrix4.multiplyByPointAsVector(enuToEcef, new Cesium.Cartesian3(wr[0][0], wr[0][1], wr[0][2]), new Cesium.Cartesian3()), 1, 0, 0);
        const fE = safeNormalize(Cesium.Matrix4.multiplyByPointAsVector(enuToEcef, new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]), new Cesium.Cartesian3()), 0, 1, 0);
        const uE = safeNormalize(Cesium.Matrix4.multiplyByPointAsVector(enuToEcef, new Cesium.Cartesian3(wr[2][0], wr[2][1], wr[2][2]), new Cesium.Cartesian3()), 0, 0, 1);

        const rot = new Cesium.Matrix3(
          rE.x, fE.x, uE.x,
          rE.y, fE.y, uE.y,
          rE.z, fE.z, uE.z
        );

        const cam    = geofs.api.viewer && geofs.api.viewer.scene && geofs.api.viewer.scene.camera;
        if (!cam || !isFiniteVec3(cam.position) || !isFiniteVec3(cam.direction)) return;
        const camPos = cam.position;
        const camDir = cam.direction;

        let below400 = 0;
        hpSlots.forEach(slot => {
          if (!slot.missile) return;
          const o = slot.cfg;
          const wx = origin.x + rE.x * o.r + fE.x * o.f + uE.x * o.u;
          const wy = origin.y + rE.y * o.r + fE.y * o.f + uE.y * o.u;
          const wz = origin.z + rE.z * o.r + fE.z * o.f + uE.z * o.u;
          const dx = wx - camPos.x, dy = wy - camPos.y, dz = wz - camPos.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (Number.isFinite(dist) && dist < 400) below400++;
        });
        const perfBump = below400 > LOD_PERF_CAP ? 1 : 0;

        hpSlots.forEach(slot => {
          const o = slot.cfg;
          const wx = origin.x + rE.x * o.r + fE.x * o.f + uE.x * o.u;
          const wy = origin.y + rE.y * o.r + fE.y * o.f + uE.y * o.u;
          const wz = origin.z + rE.z * o.r + fE.z * o.f + uE.z * o.u;
          if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return;

          const translation = new Cesium.Cartesian3(wx, wy, wz);
          const mat = Cesium.Matrix4.fromRotationTranslation(rot, translation);

          if (isAlivePrimitive(slot.pylon)) slot.pylon.modelMatrix = mat;
          if (!slot.missile || slot.lods.length === 0) return;

          const dx   = wx - camPos.x, dy = wy - camPos.y, dz = wz - camPos.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (!Number.isFinite(dist)) return;

          let behindCamera = false;
          if (dist > 1e-4) {
            const dotX = dx / dist, dotY = dy / dist, dotZ = dz / dist;
            const dot  = dotX * camDir.x + dotY * camDir.y + dotZ * camDir.z;
            behindCamera = dot < -0.1;
          }

          if (dist >= 3000 || behindCamera) {
            slot.lods.forEach(m => { if (isAlivePrimitive(m)) m.show = false; });
            return;
          }

          let lodIdx = 4;
          if      (dist < LOD_DISTS[0]) lodIdx = 0;
          else if (dist < LOD_DISTS[1]) lodIdx = 1;
          else if (dist < LOD_DISTS[2]) lodIdx = 2;
          else if (dist < LOD_DISTS[3]) lodIdx = 3;

          if (lodIdx < 2) lodIdx = Math.min(lodIdx + perfBump, 4);

          slot.lods.forEach((m, li) => {
            if (!isAlivePrimitive(m)) return;
            if (li === lodIdx) {
              m.show = true;
              m.modelMatrix = mat;
            } else {
              m.show = false;
            }
          });
        });
      } catch (e) {}
    });

    rebuildHardpointModels();

    // -- Audio (Web Audio synthesized rocket ignition - zero 404/decode errors) -
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    function playLaunchSound() {
      try {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const nowT = audioCtx.currentTime;
        const dur  = 1.15;

        // Broadband rocket exhaust roar
        const noiseBuf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) {
          const env = i < audioCtx.sampleRate * 0.04
            ? i / (audioCtx.sampleRate * 0.04)
            : Math.exp(-(i - audioCtx.sampleRate * 0.04) / (audioCtx.sampleRate * 0.34));
          data[i] = (Math.random() * 2 - 1) * env;
        }
        const noiseSrc = audioCtx.createBufferSource();
        noiseSrc.buffer = noiseBuf;

        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1100, nowT);
        bp.frequency.exponentialRampToValueAtTime(280, nowT + dur);
        bp.Q.value = 0.7;

        const noiseGain = audioCtx.createGain();
        noiseGain.gain.setValueAtTime(0.42, nowT);
        noiseGain.gain.exponentialRampToValueAtTime(0.01, nowT + dur);

        noiseSrc.connect(bp);
        bp.connect(noiseGain);
        noiseGain.connect(audioCtx.destination);
        noiseSrc.start(nowT);

        // Rail-release ignition thump
        const osc = audioCtx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, nowT);
        osc.frequency.exponentialRampToValueAtTime(42, nowT + 0.22);
        const oscGain = audioCtx.createGain();
        oscGain.gain.setValueAtTime(0.22, nowT);
        oscGain.gain.exponentialRampToValueAtTime(0.001, nowT + 0.24);
        osc.connect(oscGain);
        oscGain.connect(audioCtx.destination);
        osc.start(nowT);
        osc.stop(nowT + 0.25);
      } catch (e) {}
    }

    // -- DCS Audio Suite (IR Growl, M61 Vulcan, RWR Chirps & Voice Alerts) --
    const bettyLastTs = {};
    let lastBettyAnyTs = 0;
    function speakBetty(phrase, minGapMs = 4500) {
      try {
        if (!CONTROLS.enableVoiceAlerts || !('speechSynthesis' in window)) return;
        const now = performance.now();
        if (now - lastBettyAnyTs < 1400) return;
        if (bettyLastTs[phrase] && now - bettyLastTs[phrase] < minGapMs) return;
        if (window.speechSynthesis.speaking) return;
        bettyLastTs[phrase] = now;
        lastBettyAnyTs = now;
        const utt = new SpeechSynthesisUtterance(phrase);
        utt.lang = 'en-US';
        utt.rate = 1.08;
        utt.pitch = 0.9;
        utt.volume = 0.85;
        window.speechSynthesis.speak(utt);
      } catch (e) {}
    }

    let lastRwrLockChirpTs = 0;
    let lastRwrNewChirpTs  = 0;
    function playRwrChirp(kind) {
      try {
        if (!CONTROLS.enableRwrAudio) return;
        const now = performance.now();
        if (kind === 'lock') {
          if (now - lastRwrLockChirpTs < 2400) return;
          lastRwrLockChirpTs = now;
        } else {
          if (now - lastRwrNewChirpTs < 1400) return;
          lastRwrNewChirpTs = now;
        }
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const t0 = audioCtx.currentTime;
        const pulses = kind === 'lock' ? 3 : 1;
        for (let p = 0; p < pulses; p++) {
          const st = t0 + p * 0.075;
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'square';
          if (kind === 'lock') {
            osc.frequency.setValueAtTime(2350, st);
            osc.frequency.setValueAtTime(1950, st + 0.03);
          } else {
            osc.frequency.setValueAtTime(1450, st);
            osc.frequency.setValueAtTime(1850, st + 0.035);
          }
          gain.gain.setValueAtTime(0.065, st);
          gain.gain.exponentialRampToValueAtTime(0.001, st + 0.06);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(st);
          osc.stop(st + 0.065);
        }
      } catch (e) {}
    }

    let irGrowlNodes = null;
    function stopIrGrowl() {
      if (!irGrowlNodes) return;
      try {
        const { osc, lfo, masterGain } = irGrowlNodes;
        irGrowlNodes = null;
        try { masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.03); } catch (e) {}
        setTimeout(() => {
          try { osc.stop(); } catch (e) {}
          try { lfo.stop(); } catch (e) {}
        }, 90);
      } catch (e) { irGrowlNodes = null; }
    }

    function updateIrGrowl() {
      try {
        const m = activeMissile || getNextMissile();
        const isIrSelected = armed && weaponMode === 'missile' && CONTROLS.enableIrGrowl && Boolean(m && m.counter === 'flares' && m.count > 0);
        if (!isIrSelected) {
          stopIrGrowl();
          return;
        }
        if (audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
          if (audioCtx.state === 'suspended') return;
        }
        if (!irGrowlNodes) {
          const osc = audioCtx.createOscillator();
          const lfo = audioCtx.createOscillator();
          const lfoGain = audioCtx.createGain();
          const bp = audioCtx.createBiquadFilter();
          const masterGain = audioCtx.createGain();

          osc.type = 'sawtooth';
          osc.frequency.value = 195;
          lfo.type = 'sine';
          lfo.frequency.value = 18;
          lfoGain.gain.value = 0.03;

          bp.type = 'bandpass';
          bp.frequency.value = 950;
          bp.Q.value = 1.4;

          masterGain.gain.value = 0.065;

          lfo.connect(lfoGain);
          lfoGain.connect(masterGain.gain);
          osc.connect(bp);
          bp.connect(masterGain);
          masterGain.connect(audioCtx.destination);

          osc.start();
          lfo.start();
          irGrowlNodes = { osc, lfo, lfoGain, bp, masterGain };
        }

        let irLocked = false;
        if (lockedPlayer) {
          const tLLA = getLivePosition(lockedPlayer.id) || getPlayerLLA(lockedPlayer.marker, lockedPlayer.id);
          if (tLLA && getTargetNoseAngleDeg(tLLA) <= 45) irLocked = true;
        }

        const tNow = audioCtx.currentTime;
        if (irLocked) {
          irGrowlNodes.osc.frequency.setTargetAtTime(840, tNow, 0.04);
          irGrowlNodes.lfo.frequency.setTargetAtTime(44, tNow, 0.04);
          irGrowlNodes.bp.frequency.setTargetAtTime(1650, tNow, 0.04);
          irGrowlNodes.masterGain.gain.setTargetAtTime(0.125, tNow, 0.04);
        } else {
          irGrowlNodes.osc.frequency.setTargetAtTime(195, tNow, 0.05);
          irGrowlNodes.lfo.frequency.setTargetAtTime(18, tNow, 0.05);
          irGrowlNodes.bp.frequency.setTargetAtTime(920, tNow, 0.05);
          irGrowlNodes.masterGain.gain.setTargetAtTime(0.065, tNow, 0.05);
        }
      } catch (e) {}
    }

    let gunAudioNodes = null;
    function startGunAudio() {
      try {
        if (!CONTROLS.enableGunAudio || gunAudioNodes) return;
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const tNow = audioCtx.currentTime;

        const dur = 0.6;
        const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;

        const noiseSrc = audioCtx.createBufferSource();
        noiseSrc.buffer = buf;
        noiseSrc.loop = true;

        const noiseBp = audioCtx.createBiquadFilter();
        noiseBp.type = 'bandpass';
        noiseBp.frequency.value = 1150;
        noiseBp.Q.value = 0.65;

        const buzzOsc = audioCtx.createOscillator();
        buzzOsc.type = 'sawtooth';
        buzzOsc.frequency.value = 98; // ~5880 RPM M61A1 Vulcan

        const buzzLp = audioCtx.createBiquadFilter();
        buzzLp.type = 'lowpass';
        buzzLp.frequency.value = 520;

        const chopLfo = audioCtx.createOscillator();
        chopLfo.type = 'sine';
        chopLfo.frequency.value = 98;
        const chopGain = audioCtx.createGain();
        chopGain.gain.value = 0.14;

        const masterGain = audioCtx.createGain();
        masterGain.gain.setValueAtTime(0.001, tNow);
        masterGain.gain.linearRampToValueAtTime(0.24, tNow + 0.03);

        noiseSrc.connect(noiseBp);
        noiseBp.connect(masterGain);
        buzzOsc.connect(buzzLp);
        buzzLp.connect(masterGain);
        chopLfo.connect(chopGain);
        chopGain.connect(masterGain.gain);
        masterGain.connect(audioCtx.destination);

        noiseSrc.start(tNow);
        buzzOsc.start(tNow);
        chopLfo.start(tNow);

        gunAudioNodes = { noiseSrc, buzzOsc, chopLfo, masterGain };
      } catch (e) {}
    }

    function stopGunAudio() {
      if (!gunAudioNodes) return;
      const nodes = gunAudioNodes;
      gunAudioNodes = null;
      try {
        const tNow = audioCtx.currentTime;
        nodes.masterGain.gain.setTargetAtTime(0.0001, tNow, 0.025);
        setTimeout(() => {
          try { nodes.noiseSrc.stop(); } catch (e) {}
          try { nodes.buzzOsc.stop(); } catch (e) {}
          try { nodes.chopLfo.stop(); } catch (e) {}
        }, 70);

        // Short Vulcan barrel spin-down whirr
        const spin = audioCtx.createOscillator();
        const spinGain = audioCtx.createGain();
        spin.type = 'triangle';
        spin.frequency.setValueAtTime(115, tNow);
        spin.frequency.exponentialRampToValueAtTime(38, tNow + 0.16);
        spinGain.gain.setValueAtTime(0.08, tNow);
        spinGain.gain.exponentialRampToValueAtTime(0.001, tNow + 0.17);
        spin.connect(spinGain);
        spinGain.connect(audioCtx.destination);
        spin.start(tNow);
        spin.stop(tNow + 0.18);
      } catch (e) {}
    }

    function playGunHitSound() {
      try {
        if (!CONTROLS.enableGunAudio) return;
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const tNow = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(420, tNow);
        osc.frequency.exponentialRampToValueAtTime(110, tNow + 0.07);
        gain.gain.setValueAtTime(0.22, tNow);
        gain.gain.exponentialRampToValueAtTime(0.001, tNow + 0.08);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(tNow);
        osc.stop(tNow + 0.085);
      } catch (e) {}
    }

    // -- Helpers & Unified Target Discovery --------------------------------
    function isOnScreen(p) {
      return p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
             p.x >= 0 && p.y >= 0 &&
             p.x <= window.innerWidth && p.y <= window.innerHeight;
    }

    function getLivePosition(id) {
      try {
        const user = multiplayer.users && multiplayer.users[id];
        const lla = (user && user.referencePoint && user.referencePoint.lla) || (user && user.lla);
        if (lla && isValidLLA(lla[0], lla[1], lla[2] != null ? lla[2] : 3000)) {
          return {
            lat: lla[0],
            lon: lla[1],
            altMeters: Number.isFinite(lla[2]) ? lla[2] : 3000,
          };
        }
        return null;
      } catch (e) { return null; }
    }

    function getPlayerLLA(marker, id) {
      if (id) { const live = getLivePosition(id); if (live) return live; }
      try {
        const ll = marker && marker._marker && marker._marker._latlng;
        if (!ll) return null;
        const label = marker.label || '';
        const flM   = label.match(/FL(\d+)/);
        const ftM   = label.match(/([\d.]+)ft/);
        const altM  = flM ? parseInt(flM[1], 10) * 100 * 0.3048
                    : ftM ? parseFloat(ftM[1]) * 0.3048 : 3000;
        return { lat: ll.lat, lon: ll.lng, altMeters: altM };
      } catch (e) { return null; }
    }

    function getCallsign(marker, user) {
      if (user && user.callsign) {
        return String(user.callsign).replace(/<[^>]+>/g, '').trim() || 'UNKNOWN';
      }
      const label = (marker && marker.label) || '';
      return label.split('<br/>')[0].replace(/<[^>]+>/g, '').trim() || 'UNKNOWN';
    }

    // Merge multiplayer.users + ui.playerMarkers so every plane visible in sky/radar is lockable
    function getAllTargets() {
      const map = new Map();
      const myId = (multiplayer.user && multiplayer.user.id != null)
        ? String(multiplayer.user.id)
        : null;
      const markers = (window.ui && ui.playerMarkers) || {};

      Object.entries(multiplayer.users || {}).forEach(([id, u]) => {
        if (!u || (myId && id === myId)) return;
        const lla = getLivePosition(id) || getPlayerLLA(markers[id], id);
        if (!lla) return;
        map.set(id, {
          id,
          callsign: getCallsign(markers[id], u),
          marker: markers[id] || null,
          lla,
        });
      });

      Object.entries(markers).forEach(([id, mk]) => {
        if (map.has(id) || !mk || (myId && id === myId)) return;
        const lla = getPlayerLLA(mk, id);
        if (!lla) return;
        map.set(id, {
          id,
          callsign: getCallsign(mk, null),
          marker: mk,
          lla,
        });
      });

      return Array.from(map.values());
    }

    function haversineM(lat1, lon1, lat2, lon2) {
      const R    = 6371000;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLon = (lon2 - lon1) * Math.PI / 180;
      const a    = Math.sin(dLat/2)**2 +
                   Math.cos(lat1*Math.PI/180) * Math.cos(lat2*Math.PI/180) *
                   Math.sin(dLon/2)**2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    }

    function calcBearingDeg(lat1, lon1, lat2, lon2) {
      const p1 = lat1 * Math.PI / 180;
      const p2 = lat2 * Math.PI / 180;
      const dl = (lon2 - lon1) * Math.PI / 180;
      const y = Math.sin(dl) * Math.cos(p2);
      const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
      return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    }

    function isCockpitCamera() {
      try {
        const cam = window.geofs && geofs.camera;
        if (!cam) return false;
        const modeObj = cam.modes && cam.modes[cam.currentMode];
        const modeName = cam.currentModeName || (modeObj && modeObj.name) || '';
        if (typeof modeName === 'string' && modeName.toLowerCase().includes('cockpit')) return true;
        return cam.currentMode === 1;
      } catch (e) { return false; }
    }

    function getAircraftForwardECEF() {
      try {
        const ac = geofs.aircraft && geofs.aircraft.instance;
        if (!ac || !ac.llaLocation || !ac.object3d || !ac.object3d.worldRotation) return null;
        const lla = ac.llaLocation;
        const wr  = ac.object3d.worldRotation;
        if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[1]) return null;
        const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
        if (!isFiniteVec3(origin)) return null;
        const enu = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
        const fE = safeNormalize(
          Cesium.Matrix4.multiplyByPointAsVector(enu,
            new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]),
            new Cesium.Cartesian3()),
          0, 1, 0
        );
        return { origin, fE };
      } catch (e) { return null; }
    }

    function getTargetNoseAngleDeg(targetLLA) {
      try {
        if (!targetLLA || !isValidLLA(targetLLA.lat, targetLLA.lon, targetLLA.altMeters)) return 180;
        const acFwd = getAircraftForwardECEF();
        if (!acFwd) return 180;
        const tPos = Cesium.Cartesian3.fromDegrees(targetLLA.lon, targetLLA.lat, targetLLA.altMeters);
        if (!isFiniteVec3(tPos)) return 180;
        const dx = tPos.x - acFwd.origin.x;
        const dy = tPos.y - acFwd.origin.y;
        const dz = tPos.z - acFwd.origin.z;
        const mag = Math.hypot(dx, dy, dz);
        if (!Number.isFinite(mag) || mag < 1) return 0;
        const dot = Math.max(-1, Math.min(1, (dx * acFwd.fE.x + dy * acFwd.fE.y + dz * acFwd.fE.z) / mag));
        return (Math.acos(dot) * 180) / Math.PI;
      } catch (e) { return 180; }
    }

    function getNoseScreenPos() {
      try {
        const scene = geofs.api.viewer && geofs.api.viewer.scene;
        const acFwd = getAircraftForwardECEF();
        if (!scene || !acFwd) return null;
        const nosePoint = new Cesium.Cartesian3(
          acFwd.origin.x + acFwd.fE.x * 500000,
          acFwd.origin.y + acFwd.fE.y * 500000,
          acFwd.origin.z + acFwd.fE.z * 500000
        );
        const cam = scene.camera;
        if (cam && isFiniteVec3(cam.position) && isFiniteVec3(cam.direction)) {
          const tx = nosePoint.x - cam.position.x;
          const ty = nosePoint.y - cam.position.y;
          const tz = nosePoint.z - cam.position.z;
          const mag = Math.hypot(tx, ty, tz) || 1;
          const dot = (tx * cam.direction.x + ty * cam.direction.y + tz * cam.direction.z) / mag;
          if (!Number.isFinite(dot) || dot <= 0.15) return null; // > ~81 deg away from camera view
        }
        const screen = Cesium.SceneTransforms.worldToWindowCoordinates(scene, nosePoint);
        if (!screen || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)) return null;
        return screen;
      } catch (e) { return null; }
    }

    function getScreenPosFromLLA(lla) {
      try {
        if (!lla || !isValidLLA(lla.lat, lla.lon, lla.altMeters)) return null;
        const world = Cesium.Cartesian3.fromDegrees(lla.lon, lla.lat, lla.altMeters);
        if (!isFiniteVec3(world)) return null;
        const scene = geofs.api.viewer && geofs.api.viewer.scene;
        const cam = scene && scene.camera;
        if (cam && isFiniteVec3(cam.position) && isFiniteVec3(cam.direction)) {
          const tx = world.x - cam.position.x;
          const ty = world.y - cam.position.y;
          const tz = world.z - cam.position.z;
          const mag = Math.hypot(tx, ty, tz) || 1;
          const dot = (tx * cam.direction.x + ty * cam.direction.y + tz * cam.direction.z) / mag;
          if (!Number.isFinite(dot) || dot <= 0.05) return null; // behind camera
        }
        const sp = Cesium.SceneTransforms.worldToWindowCoordinates(scene, world);
        return (sp && Number.isFinite(sp.x) && Number.isFinite(sp.y)) ? sp : null;
      } catch (e) { return null; }
    }

    function getPlayerScreenPos(marker, id) {
      const lla = getPlayerLLA(marker, id);
      return getScreenPosFromLLA(lla);
    }

    function screenDist(a, b) {
      return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
    }

    function getAircraftBasisECEF() {
      try {
        const ac = geofs.aircraft && geofs.aircraft.instance;
        if (!ac || !ac.llaLocation || !ac.object3d || !ac.object3d.worldRotation) return null;
        const lla = ac.llaLocation;
        const wr = ac.object3d.worldRotation;
        if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[0] || !wr[1] || !wr[2]) return null;
        const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
        if (!isFiniteVec3(origin)) return null;
        const enu = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
        const rE = safeNormalize(Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[0][0], wr[0][1], wr[0][2]), new Cesium.Cartesian3()), 1, 0, 0);
        const fE = safeNormalize(Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]), new Cesium.Cartesian3()), 0, 1, 0);
        const uE = safeNormalize(Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[2][0], wr[2][1], wr[2][2]), new Cesium.Cartesian3()), 0, 0, 1);
        return { origin, rE, fE, uE };
      } catch (e) { return null; }
    }

    // Independent 3D acquisition: BORE (10 deg cone), VS (Vertical Scan high-G dogfight bar), + JHMCS HOBS IR slaving
    function findTargetInAcqVolume(np) {
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation) return null;
      const myLLA = ac.llaLocation;
      if (!isValidLLA(myLLA[0], myLLA[1], myLLA[2])) return null;
      const basis = getAircraftBasisECEF();
      const cockpitSideLook = isCockpitCamera() && !np;
      const curMsl = activeMissile || getNextMissile();
      const canHobsSlave = cockpitSideLook && weaponMode === 'missile' && curMsl && curMsl.seeker === 'IR' && curMsl.count > 0;

      if (canHobsSlave) {
        const scene = geofs.api.viewer && geofs.api.viewer.scene;
        const cam = scene && scene.camera;
        if (cam && isFiniteVec3(cam.position) && isFiniteVec3(cam.direction)) {
          let bestHobs = null;
          let bestCamAng = 14;
          const maxBoresight = curMsl.offBoresightDeg || 40;
          getAllTargets().forEach(t => {
            const distM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
            if (distM > Math.min(RANGE_M, curMsl.maxRangeM || RANGE_M)) return;
            if (getTargetNoseAngleDeg(t.lla) > maxBoresight) return;
            const tPos = Cesium.Cartesian3.fromDegrees(t.lla.lon, t.lla.lat, t.lla.altMeters);
            if (!isFiniteVec3(tPos)) return;
            const dx = tPos.x - cam.position.x, dy = tPos.y - cam.position.y, dz = tPos.z - cam.position.z;
            const mag = Math.hypot(dx, dy, dz) || 1;
            const dot = Math.max(-1, Math.min(1, (dx * cam.direction.x + dy * cam.direction.y + dz * cam.direction.z) / mag));
            const camAng = (Math.acos(dot) * 180) / Math.PI;
            if (camAng < bestCamAng) {
              bestCamAng = camAng;
              bestHobs = { id: t.id, callsign: t.callsign, marker: t.marker };
            }
          });
          if (bestHobs) return bestHobs;
        }
      }

      let best = null;
      let bestMetric = basis ? NOSE_ACQ_DEG : LOCK_PX;

      getAllTargets().forEach(t => {
        const distM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
        if (distM > RANGE_M) return;

        if (basis) {
          const tPos = Cesium.Cartesian3.fromDegrees(t.lla.lon, t.lla.lat, t.lla.altMeters);
          if (!isFiniteVec3(tPos)) return;
          const dx = tPos.x - basis.origin.x, dy = tPos.y - basis.origin.y, dz = tPos.z - basis.origin.z;
          const mag = Math.hypot(dx, dy, dz) || 1;
          const pFwd = (dx * basis.fE.x + dy * basis.fE.y + dz * basis.fE.z) / mag;
          const pRgt = (dx * basis.rE.x + dy * basis.rE.y + dz * basis.rE.z) / mag;
          const pUp  = (dx * basis.uE.x + dy * basis.uE.y + dz * basis.uE.z) / mag;
          const ang = (Math.acos(Math.max(-1, Math.min(1, pFwd))) * 180) / Math.PI;

          if ((acmMode === 'VS' || weaponMode === 'dogfight') && distM <= 24000) {
            const azDeg = (Math.atan2(pRgt, Math.max(pFwd, 0.01)) * 180) / Math.PI;
            const elDeg = (Math.atan2(pUp, Math.max(pFwd, 0.01)) * 180) / Math.PI;
            if (pFwd > 0.25 && Math.abs(azDeg) <= 8.5 && elDeg >= -4 && elDeg <= 38) {
              const vsScore = Math.abs(azDeg) + Math.max(0, elDeg) * 0.12;
              if (!best || vsScore < bestMetric) {
                bestMetric = vsScore;
                best = { id: t.id, callsign: t.callsign, marker: t.marker };
              }
            }
          } else if (ang <= NOSE_ACQ_DEG && ang < bestMetric) {
            bestMetric = ang;
            best = { id: t.id, callsign: t.callsign, marker: t.marker };
          }
        } else if (np) {
          const sp = getScreenPosFromLLA(t.lla);
          if (!sp) return;
          const sd = screenDist(sp, np);
          if (sd < bestMetric) {
            bestMetric = sd;
            best = { id: t.id, callsign: t.callsign, marker: t.marker };
          }
        }
      });
      return best;
    }

    // -- Missile 3D Proportional Navigation Kinematics & Physics ------------
    function fireMissileSmoke(startLLA, target, missileDef, onImpact, onMiss) {
      if (!startLLA || !isValidLLA(startLLA[0], startLLA[1], startLLA[2])) return;
      const def = missileDef || {
        name: 'AIM-120', seeker: 'ARH', fox: 3, maxMach: 4.0, burnSec: 8.5, maxG: 38,
        maxRangeM: 50000, loft: true, pitbullM: 15000,
      };
      const missileId = myPilotId + '_m_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 99999);
      const tgtMeta = getTargetNetMeta(target);
      const anchor = { lla: [startLLA[0], startLLA[1], startLLA[2], 0, 0, 0] };

      const mPos = Cesium.Cartesian3.fromDegrees(startLLA[1], startLLA[0], startLLA[2]);
      if (!isFiniteVec3(mPos)) return;

      const initTarget = getLivePosition(target.id);
      let lastKnownTarget = initTarget
        ? { lat: initTarget.lat, lon: initTarget.lon, altMeters: initTarget.altMeters }
        : { lat: startLLA[0], lon: startLLA[1], altMeters: startLLA[2] };

      const ac = geofs.aircraft && geofs.aircraft.instance;
      const ownSpdMps = Math.max(120, (ac && (ac.trueSpeed || ac.groundSpeed)) || 260);
      const basis = getAircraftBasisECEF();
      let dirVec = basis
        ? basis.fE.clone()
        : safeNormalize(
            Cesium.Cartesian3.subtract(
              Cesium.Cartesian3.fromDegrees(lastKnownTarget.lon, lastKnownTarget.lat, lastKnownTarget.altMeters),
              mPos,
              new Cesium.Cartesian3()
            ),
            0, 1, 0
          );

      // Rail-launch speed = ownship velocity + initial booster kick
      let speedMps = ownSpdMps + 115;
      let mVel = new Cesium.Cartesian3(dirVec.x * speedMps, dirVec.y * speedMps, dirVec.z * speedMps);

      let emitter = null;
      try {
        if (geofs.fx && geofs.fx.ParticleEmitter && multiplayer.contrailEmitters && multiplayer.contrailEmitters[1]) {
          emitter = new geofs.fx.ParticleEmitter(Object.assign({},
            multiplayer.contrailEmitters[1], {
              anchor, duration: 65000, rate: 0.08, life: 10000,
              size: [8, 22], startOpacity: 1.0, endOpacity: 0.0,
            }
          ));
        }
      } catch (e) { emitter = null; }

      const viewer = geofs.api.viewer;
      let curLat = startLLA[0], curLon = startLLA[1], curAlt = startLLA[2];
      let lastPos  = mPos.clone();
      let lastQuat = Cesium.Quaternion.IDENTITY.clone();

      const flightTracker = {
        missileId,
        targetId: target.id,
        missileName: def.name,
        fox: def.fox || 3,
        seeker: def.seeker || 'ARH',
        isPitbull: def.fox !== 3,
        remainingSec: 0,
        distToPitbullM: 0,
        speedMps,
      };
      activeFlights.push(flightTracker);

      let missileEntity = null;
      try {
        missileEntity = viewer.entities.add({
          position: new Cesium.CallbackProperty(() => lastPos, false),
          orientation: new Cesium.CallbackProperty(() => {
            try {
              const dir = safeNormalize(mVel, 0, 1, 0);
              const up  = new Cesium.Cartesian3(0, 0, 1);
              const dot = Math.max(-1, Math.min(1, Cesium.Cartesian3.dot(up, dir)));
              const cross = Cesium.Cartesian3.cross(up, dir, new Cesium.Cartesian3());
              const crossMag = Cesium.Cartesian3.magnitude(cross);
              let q;
              if (!Number.isFinite(crossMag) || crossMag < 1e-4) {
                q = dot >= 0
                  ? Cesium.Quaternion.IDENTITY
                  : Cesium.Quaternion.fromAxisAngle(Cesium.Cartesian3.UNIT_X, Math.PI);
              } else {
                const axis = new Cesium.Cartesian3(cross.x / crossMag, cross.y / crossMag, cross.z / crossMag);
                q = Cesium.Quaternion.fromAxisAngle(axis, Math.acos(dot));
              }
              if (q && Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w)) {
                lastQuat = q;
              }
              return lastQuat;
            } catch (e) { return lastQuat; }
          }, false),
          cylinder: {
            length: 5.0, topRadius: 0.12, bottomRadius: 0.22,
            material: Cesium.Color.fromCssColorString('#dddddd'), outline: false,
          },
        });
      } catch (e) { missileEntity = null; }

      const TICK_MS = 40;
      const dt = TICK_MS / 1000;
      let finished = false;
      let elapsedSec = 0;
      let minDistSeen = Infinity;
      let lockLostSec = 0;
      let prevTgtPos = Cesium.Cartesian3.fromDegrees(lastKnownTarget.lon, lastKnownTarget.lat, lastKnownTarget.altMeters);
      let estTgtVel = new Cesium.Cartesian3(0, 0, 0);
      let prevTgtTs = performance.now();
      let lastNetEmitTs = 0;
      let lastTestedFlareTs = 0;
      let lastTestedChaffTs = 0;
      let spoofOutcome = null;
      let spoofReason = null;
      let spoofDecoyPos = null;
      let spoofDecoyVel = null;
      let spoofTimerSec = 0;

      const initLaunchDistM = isFiniteVec3(prevTgtPos) ? Cesium.Cartesian3.distance(mPos, prevTgtPos) : 0;
      const doLoft = Boolean(def.loft && initLaunchDistM > 18520);

      // Broadcast real launch immediately to combat relay so target receives exact Fox 1/2/3 alert
      emitCombatEvent({
        type: 'missile_launch',
        missileId,
        shooterId: myPilotId,
        shooterCallsign: getOwnPilotMeta().callsign,
        targetId: tgtMeta.targetId,
        targetUid: tgtMeta.targetUid,
        targetCallsign: tgtMeta.targetCallsign,
        targetLLA: tgtMeta.targetLLA,
        missileName: def.name,
        fox: def.fox || 3,
        seeker: def.seeker || 'ARH',
        counter: def.counter || (def.seeker === 'IR' ? 'flares' : 'chaff'),
        lla: [startLLA[0], startLLA[1], startLLA[2]],
        distM: Math.round(initLaunchDistM),
        etaSec: Math.max(1, Math.round(initLaunchDistM / Math.max(380, speedMps))),
        isPitbull: flightTracker.isPitbull,
      });

      function removeTracker() {
        const idx = activeFlights.indexOf(flightTracker);
        if (idx !== -1) activeFlights.splice(idx, 1);
      }

      function cleanupEntityAndEmitter() {
        if (missileEntity) {
          try {
            if (viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) {
              viewer.entities.remove(missileEntity);
            }
          } catch (e) {}
          missileEntity = null;
        }
        if (emitter) {
          try { emitter.rate = 0; } catch (e) {}
          const em = emitter;
          emitter = null;
          setTimeout(() => { try { em.destroy(); } catch (e) {} }, 10000);
        }
      }

      function failMissile(reason, outcomeCode = 'MISSED') {
        if (finished) return;
        finished = true;
        clearInterval(moveInterval);
        removeTracker();
        cleanupEntityAndEmitter();
        emitCombatEvent({
          type: 'missile_result',
          missileId,
          shooterId: myPilotId,
          shooterCallsign: getOwnPilotMeta().callsign,
          targetId: tgtMeta.targetId,
          targetUid: tgtMeta.targetUid,
          targetCallsign: tgtMeta.targetCallsign,
          targetLLA: lastKnownTarget,
          missileName: def.name,
          fox: def.fox || 3,
          outcome: outcomeCode,
          reason,
        });
        if (typeof onMiss === 'function') onMiss(reason);
      }

      const moveInterval = setInterval(() => {
        if (finished) return;
        elapsedSec += dt;
        const nowMs = performance.now();
        const nowEpoch = Date.now();

        const live = getLivePosition(target.id);
        if (live) lastKnownTarget = live;
        const tgtPos = Cesium.Cartesian3.fromDegrees(lastKnownTarget.lon, lastKnownTarget.lat, lastKnownTarget.altMeters);
        if (!isFiniteVec3(tgtPos) || !isFiniteVec3(mPos)) {
          failMissile('GUIDANCE ERROR', 'MISSED');
          return;
        }

        // Track target ECEF velocity (prefer smooth target kinematics tracker if present)
        const kinRec = tgtKinematics[target.id];
        if (kinRec && nowMs - kinRec.ts < 600) {
          estTgtVel.x = kinRec.vx;
          estTgtVel.y = kinRec.vy;
          estTgtVel.z = kinRec.vz;
        } else {
          const dtVel = (nowMs - prevTgtTs) / 1000;
          if (dtVel >= 0.08 && isFiniteVec3(prevTgtPos)) {
            const dx = (tgtPos.x - prevTgtPos.x) / dtVel;
            const dy = (tgtPos.y - prevTgtPos.y) / dtVel;
            const dz = (tgtPos.z - prevTgtPos.z) / dtVel;
            if (Math.hypot(dx, dy, dz) < 950) {
              estTgtVel.x = estTgtVel.x * 0.55 + dx * 0.45;
              estTgtVel.y = estTgtVel.y * 0.55 + dy * 0.45;
              estTgtVel.z = estTgtVel.z * 0.55 + dz * 0.45;
            }
            prevTgtPos = tgtPos.clone();
            prevTgtTs = nowMs;
          }
        }

        const trueRelPos = new Cesium.Cartesian3(tgtPos.x - mPos.x, tgtPos.y - mPos.y, tgtPos.z - mPos.z);
        const trueDist3D = Math.hypot(trueRelPos.x, trueRelPos.y, trueRelPos.z);
        if (!Number.isFinite(trueDist3D)) { failMissile('GUIDANCE LOST', 'MISSED'); return; }
        minDistSeen = Math.min(minDistSeen, trueDist3D);

        // Real defender countermeasure spoofing check (Flares defeat Fox 2 IR; Chaff defeats Fox 1/3 Radar)
        if (!spoofOutcome) {
          const cms = getTargetCmsRecord(target);
          if (cms) {
            if (def.seeker === 'IR' && cms.lastFlareTs &&
                nowEpoch - cms.lastFlareTs < 3800 &&
                cms.lastFlareTs !== lastTestedFlareTs &&
                trueDist3D < 8200 && elapsedSec > 0.55) {
              lastTestedFlareTs = cms.lastFlareTs;
              const flareProb = def.name === 'AIM-9X' ? 0.68 : def.name === 'R-73' ? 0.78 : 0.86;
              if (Math.random() < flareProb) {
                spoofOutcome = 'SPOOFED_FLARES';
                spoofReason = 'MISSED - SPOOFED BY FLARES';
              }
            } else if ((def.seeker === 'SARH' || def.seeker === 'ARH') && cms.lastChaffTs &&
                nowEpoch - cms.lastChaffTs < 4200 &&
                cms.lastChaffTs !== lastTestedChaffTs &&
                trueDist3D < 16500 && elapsedSec > 0.9) {
              lastTestedChaffTs = cms.lastChaffTs;
              const chaffProb = def.seeker === 'SARH' ? 0.82 : 0.74;
              if (Math.random() < chaffProb) {
                spoofOutcome = 'SPOOFED_CHAFF';
                spoofReason = 'MISSED - SPOOFED BY CHAFF';
              }
            }
            if (spoofOutcome) {
              const upDec = safeNormalize(tgtPos, 0, 0, 1);
              const sideAxis = safeNormalize(Cesium.Cartesian3.cross(upDec, safeNormalize(mVel, 0, 1, 0), new Cesium.Cartesian3()), 1, 0, 0);
              const sideSign = Math.random() < 0.5 ? -1 : 1;
              spoofDecoyPos = new Cesium.Cartesian3(
                tgtPos.x + sideAxis.x * sideSign * 95 - upDec.x * 55,
                tgtPos.y + sideAxis.y * sideSign * 95 - upDec.y * 55,
                tgtPos.z + sideAxis.z * sideSign * 95 - upDec.z * 55
              );
              spoofDecoyVel = new Cesium.Cartesian3(
                sideAxis.x * sideSign * 22 - upDec.x * 16,
                sideAxis.y * sideSign * 22 - upDec.y * 16,
                sideAxis.z * sideSign * 22 - upDec.z * 16
              );
            }
          }
        }

        if (spoofDecoyPos && spoofDecoyVel) {
          spoofTimerSec += dt;
          spoofDecoyPos.x += spoofDecoyVel.x * dt;
          spoofDecoyPos.y += spoofDecoyVel.y * dt;
          spoofDecoyPos.z += spoofDecoyVel.z * dt;
        }

        const guidePos = spoofDecoyPos || tgtPos;
        const relPos = new Cesium.Cartesian3(guidePos.x - mPos.x, guidePos.y - mPos.y, guidePos.z - mPos.z);
        const dist3D = Math.hypot(relPos.x, relPos.y, relPos.z);

        const pitbullRange = def.pitbullM || 0;
        const playerHoldingTargetLock = Boolean(lockedPlayer && lockedPlayer.id === target.id);

        if (def.fox === 3 && !spoofOutcome) {
          if (trueDist3D <= pitbullRange) flightTracker.isPitbull = true;
          flightTracker.distToPitbullM = Math.max(0, trueDist3D - pitbullRange);
        }

        // Guidance check: SARH needs continuous lock; ARH needs lock until Pitbull
        let hasGuidance = true;
        if (!spoofOutcome) {
          if (def.seeker === 'SARH') {
            if (!playerHoldingTargetLock) {
              lockLostSec += dt;
              if (lockLostSec > 1.35) hasGuidance = false;
            } else {
              lockLostSec = 0;
            }
          } else if (def.seeker === 'ARH' && !flightTracker.isPitbull) {
            if (!playerHoldingTargetLock) {
              lockLostSec += dt;
              if (lockLostSec > 1.8) hasGuidance = false;
            } else {
              lockLostSec = 0;
            }
          }
        }

        const prevPos = mPos.clone();
        const curDir = safeNormalize(mVel, dirVec.x, dirVec.y, dirVec.z);
        const speedNow = Math.max(10, Math.hypot(mVel.x, mVel.y, mVel.z));
        const sos = getSpeedOfSoundMps(curAlt);
        const maxSpdMps = (def.maxMach || 3.5) * sos;

        const losDir = new Cesium.Cartesian3(relPos.x / Math.max(dist3D, 1), relPos.y / Math.max(dist3D, 1), relPos.z / Math.max(dist3D, 1));
        const losCos = Math.max(-1, Math.min(1, curDir.x * losDir.x + curDir.y * losDir.y + curDir.z * losDir.z));
        const losOffDeg = (Math.acos(losCos) * 180) / Math.PI;
        if (elapsedSec > 1.6 && losOffDeg > 78 && dist3D > 200) {
          hasGuidance = false;
        }

        // Proportional Navigation (N = 3.8) + BVR lofting (or homing onto chaff/flare decoy)
        let accelLat = new Cesium.Cartesian3(0, 0, 0);
        let commandedG = 0;
        if (hasGuidance && elapsedSec > 0.25) {
          const aimDir = losDir.clone();
          if (!spoofOutcome && doLoft && !flightTracker.isPitbull && trueDist3D > 12500 && elapsedSec < 18) {
            const upRadial = safeNormalize(mPos, 0, 0, 1);
            const loftBlend = Math.max(0, Math.min(0.34, (trueDist3D - 12500) / 36000));
            aimDir.x += upRadial.x * loftBlend;
            aimDir.y += upRadial.y * loftBlend;
            aimDir.z += upRadial.z * loftBlend;
            const aimMag = Math.hypot(aimDir.x, aimDir.y, aimDir.z) || 1;
            aimDir.x /= aimMag; aimDir.y /= aimMag; aimDir.z /= aimMag;
          }

          const gVelX = spoofDecoyVel ? spoofDecoyVel.x : estTgtVel.x;
          const gVelY = spoofDecoyVel ? spoofDecoyVel.y : estTgtVel.y;
          const gVelZ = spoofDecoyVel ? spoofDecoyVel.z : estTgtVel.z;
          const vRel = new Cesium.Cartesian3(gVelX - mVel.x, gVelY - mVel.y, gVelZ - mVel.z);
          const vc = -(vRel.x * losDir.x + vRel.y * losDir.y + vRel.z * losDir.z);
          const closing = Math.max(250, vc);
          const rxv = Cesium.Cartesian3.cross(relPos, vRel, new Cesium.Cartesian3());
          const rSq = Math.max(100, dist3D * dist3D);
          const omega = new Cesium.Cartesian3(rxv.x / rSq, rxv.y / rSq, rxv.z / rSq);
          const pnLat = Cesium.Cartesian3.cross(omega, curDir, new Cesium.Cartesian3());
          const N = 3.8;
          const leadCorrect = new Cesium.Cartesian3(
            (aimDir.x - curDir.x) * speedNow * 1.45,
            (aimDir.y - curDir.y) * speedNow * 1.45,
            (aimDir.z - curDir.z) * speedNow * 1.45
          );
          accelLat.x = pnLat.x * N * closing + leadCorrect.x;
          accelLat.y = pnLat.y * N * closing + leadCorrect.y;
          accelLat.z = pnLat.z * N * closing + leadCorrect.z;

          const along = accelLat.x * curDir.x + accelLat.y * curDir.y + accelLat.z * curDir.z;
          accelLat.x -= curDir.x * along;
          accelLat.y -= curDir.y * along;
          accelLat.z -= curDir.z * along;

          const airDensity = Math.exp(-Math.max(0, curAlt) / 10500);
          const availMaxG = Math.max(6, (def.maxG || 30) * Math.min(1.0, 0.35 + airDensity * 0.75));
          const maxAccel = availMaxG * 9.81;
          const reqMag = Math.hypot(accelLat.x, accelLat.y, accelLat.z);
          if (reqMag > maxAccel && reqMag > 1e-4) {
            const s = maxAccel / reqMag;
            accelLat.x *= s; accelLat.y *= s; accelLat.z *= s;
            commandedG = availMaxG;
          } else {
            commandedG = reqMag / 9.81;
          }
        }

        // Rocket Thrust (burn phase) - Atmospheric Drag - Turn-Induced G Bleed - Gravity
        const burning = elapsedSec <= (def.burnSec || 7.5);
        const airRho = Math.exp(-Math.max(0, curAlt) / 9200);
        let longAccel = 0;
        if (burning) {
          const boostMul = elapsedSec < 2.6 ? 1.55 : 0.92;
          longAccel = Math.max(0, (maxSpdMps - speedNow * 0.85) * 0.65 * boostMul);
        } else {
          if (emitter) {
            try { emitter.rate = 0.012; } catch (e) {}
          }
          const parasiticDrag = 0.000085 * airRho * speedNow * speedNow;
          const inducedDrag = 0.032 * airRho * (commandedG * commandedG);
          longAccel = -(parasiticDrag + inducedDrag);
        }

        const upR = safeNormalize(mPos, 0, 0, 1);
        mVel.x += (curDir.x * longAccel + accelLat.x - upR.x * 9.81) * dt;
        mVel.y += (curDir.y * longAccel + accelLat.y - upR.y * 9.81) * dt;
        mVel.z += (curDir.z * longAccel + accelLat.z - upR.z * 9.81) * dt;

        const nextSpeed = Math.min(maxSpdMps * 1.08, Math.max(40, Math.hypot(mVel.x, mVel.y, mVel.z)));
        const nextDir = safeNormalize(mVel, curDir.x, curDir.y, curDir.z);
        mVel.x = nextDir.x * nextSpeed;
        mVel.y = nextDir.y * nextSpeed;
        mVel.z = nextDir.z * nextSpeed;

        mPos.x += mVel.x * dt;
        mPos.y += mVel.y * dt;
        mPos.z += mVel.z * dt;
        lastPos = mPos.clone();

        const carto = Cesium.Cartographic.fromCartesian(mPos);
        if (!carto) { failMissile('OUT OF BOUNDS', 'MISSED'); return; }
        curLat = Cesium.Math.toDegrees(carto.latitude);
        curLon = Cesium.Math.toDegrees(carto.longitude);
        curAlt = carto.height;
        if (isValidLLA(curLat, curLon, curAlt)) {
          anchor.lla[0] = curLat; anchor.lla[1] = curLon; anchor.lla[2] = curAlt;
        }

        // Ground collision check
        const groundAlt = typeof getTerrainHeightM === 'function' ? getTerrainHeightM(curLat, curLon) : 0;
        if (curAlt < groundAlt + 2 && elapsedSec > 0.8) {
          failMissile('TRASHED - IMPACT TERRAIN', 'TRASHED');
          return;
        }

        // If missile was decoyed by real flares/chaff, fly past decoy and miss!
        if (spoofOutcome && (dist3D < 55 || spoofTimerSec > 1.6)) {
          failMissile(spoofReason, spoofOutcome);
          return;
        }

        // Segment closest approach proximity detonation against real target (28m lethal blast radius)
        if (!spoofOutcome) {
          const dSq = typeof pointToSegmentDistSq === 'function'
            ? pointToSegmentDistSq(tgtPos.x, tgtPos.y, tgtPos.z, prevPos.x, prevPos.y, prevPos.z, mPos.x, mPos.y, mPos.z)
            : ((tgtPos.x - mPos.x) ** 2 + (tgtPos.y - mPos.y) ** 2 + (tgtPos.z - mPos.z) ** 2);

          if (dSq <= 28 * 28) {
            finished = true;
            clearInterval(moveInterval);
            removeTracker();
            cleanupEntityAndEmitter();
            emitCombatEvent({
              type: 'missile_result',
              missileId,
              shooterId: myPilotId,
              shooterCallsign: getOwnPilotMeta().callsign,
              targetId: tgtMeta.targetId,
              targetUid: tgtMeta.targetUid,
              targetCallsign: tgtMeta.targetCallsign,
              targetLLA: lastKnownTarget,
              missileName: def.name,
              fox: def.fox || 3,
              outcome: 'HIT',
            });
            onImpact(lastKnownTarget);
            return;
          }
        }

        const newDist3D = Math.hypot(tgtPos.x - mPos.x, tgtPos.y - mPos.y, tgtPos.z - mPos.z);
        const closingMps = Math.max(nextSpeed * 0.65, 100);
        flightTracker.remainingSec = Math.max(0, Math.ceil(newDist3D / closingMps));
        flightTracker.speedMps = nextSpeed;
        if (def.fox === 3) {
          flightTracker.distToPitbullM = Math.max(0, newDist3D - pitbullRange);
        }

        // Stream live missile position to combat relay every ~240ms
        if (nowEpoch - lastNetEmitTs >= 240) {
          lastNetEmitTs = nowEpoch;
          emitCombatEvent({
            type: 'missile_update',
            missileId,
            shooterId: myPilotId,
            shooterCallsign: getOwnPilotMeta().callsign,
            targetId: tgtMeta.targetId,
            targetUid: tgtMeta.targetUid,
            targetCallsign: tgtMeta.targetCallsign,
            targetLLA: lastKnownTarget,
            missileName: def.name,
            fox: def.fox || 3,
            seeker: def.seeker || 'ARH',
            counter: def.counter || (def.seeker === 'IR' ? 'flares' : 'chaff'),
            lla: [curLat, curLon, curAlt],
            distM: Math.round(newDist3D),
            etaSec: flightTracker.remainingSec,
            isPitbull: flightTracker.isPitbull,
            spoofed: Boolean(spoofOutcome),
          });
        }

        // Real kinematic miss conditions
        if (!burning && nextSpeed < sos * 0.85 && newDist3D > 350) {
          failMissile('TRASHED - LOW ENERGY', 'TRASHED');
          return;
        }
        if (elapsedSec > 2.0 && minDistSeen < 900 && newDist3D > minDistSeen + 140) {
          failMissile(!hasGuidance ? 'MISSED - LOCK LOST' : 'MISSED - TARGET EVADED', 'MISSED');
          return;
        }
        if (!hasGuidance && !burning && elapsedSec > 8.0 && newDist3D > minDistSeen + 80) {
          failMissile('MISSED - GUIDANCE LOST', 'MISSED');
          return;
        }
      }, TICK_MS);

      setTimeout(() => {
        if (!finished) {
          failMissile('TRASHED - FUEL EXHAUSTED', 'TRASHED');
        }
      }, 65000);
    }

    // -- Suppress GeoFS Built-in Fighter HUD while Addon Master Arm is ON ---
    const GEOFS_HUD_CSS_ID = 'mxwl-suppress-geofs-hud-css';

    function ensureGeofsHudSuppressCss(hide) {
      try {
        const existing = document.getElementById(GEOFS_HUD_CSS_ID);
        if (!hide) {
          if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
          return;
        }
        if (existing) return;
        const style = document.createElement('style');
        style.id = GEOFS_HUD_CSS_ID;
        style.textContent =
          '.geofs-hud, .geofs-hud-canvas, .geofs-hud-container, .geofs-instrument-hud, .geofs-cockpit-hud, ' +
          '[class*="geofs-hud"]:not(#mxwl-dcs-hud-canvas), [id*="geofs-hud"]:not(#mxwl-dcs-hud-canvas), ' +
          '.geofs-instruments [class*="hud"]:not(#mxwl-dcs-hud-canvas), .geofs-instruments [id*="hud"]:not(#mxwl-dcs-hud-canvas), ' +
          '.geofs-overlay [class*="hud"]:not(#mxwl-dcs-hud-canvas), .geofs-overlay [id*="hud"]:not(#mxwl-dcs-hud-canvas), ' +
          'canvas[class*="hud"]:not(#mxwl-dcs-hud-canvas), canvas[id*="hud"]:not(#mxwl-dcs-hud-canvas) { ' +
          'visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; }';
        (document.head || document.documentElement).appendChild(style);
      } catch (e) {}
    }

    function isHudMatchText(val) {
      return typeof val === 'string' && val.toLowerCase().includes('hud');
    }

    function isAddonUiNode(el) {
      if (!el) return false;
      if (el === dcsHudCanvas || el.id === 'mxwl-dcs-hud-canvas') return true;
      if (typeof radarContainer !== 'undefined' && radarContainer && radarContainer.contains(el)) return true;
      if (typeof rwrContainer !== 'undefined' && rwrContainer && rwrContainer.contains(el)) return true;
      if (typeof armPanel !== 'undefined' && armPanel && armPanel.contains(el)) return true;
      return false;
    }

    function isHudInstrumentObj(key, inst) {
      if (!inst || typeof inst !== 'object') return false;
      if (isHudMatchText(key) || isHudMatchText(inst.id) || isHudMatchText(inst.name) ||
          isHudMatchText(inst.type) || isHudMatchText(inst.partName) || isHudMatchText(inst.className) ||
          isHudMatchText(inst.src) || isHudMatchText(inst.svg)) {
        return true;
      }
      const def = inst.definition;
      if (def && (isHudMatchText(def.name) || isHudMatchText(def.type) || isHudMatchText(def.file) ||
          isHudMatchText(def.url) || isHudMatchText(def.part) || isHudMatchText(def.partName) ||
          isHudMatchText(def.overlay) || isHudMatchText(def.class) ||
          isHudMatchText(def.src) || isHudMatchText(def.svg) || isHudMatchText(def.image))) {
        return true;
      }
      if (inst.element && !isAddonUiNode(inst.element)) {
        if (isHudMatchText(inst.element.id) || isHudMatchText(inst.element.className)) return true;
        const txt = String(inst.element.textContent || '').toUpperCase();
        if (txt.includes('SPD') && txt.includes('ALT') && txt.includes('HDG')) return true;
      }
      if (inst.container && !isAddonUiNode(inst.container) && (isHudMatchText(inst.container.id) || isHudMatchText(inst.container.className))) return true;
      if (inst.canvas && !isAddonUiNode(inst.canvas) && (isHudMatchText(inst.canvas.id) || isHudMatchText(inst.canvas.className))) return true;
      if (Array.isArray(inst.overlays)) {
        for (let i = 0; i < inst.overlays.length; i++) {
          const ov = inst.overlays[i];
          if (ov && (isHudMatchText(ov.file) || isHudMatchText(ov.url) || isHudMatchText(ov.name) ||
              isHudMatchText(ov.id) || isHudMatchText(ov.class) || isHudMatchText(ov.type) ||
              isHudMatchText(ov.src) || isHudMatchText(ov.svg) || isHudMatchText(ov.image))) {
            return true;
          }
        }
      }
      return false;
    }

    function suppressHudTargetObj(obj, hide) {
      if (!obj || typeof obj !== 'object') return;
      const drawMethods = ['render', 'draw', 'update', 'refresh', 'paint', 'tick'];
      if (hide) {
        drawMethods.forEach(fn => {
          if (typeof obj[fn] === 'function' && !obj['_mxwlOrig_' + fn]) {
            obj['_mxwlOrig_' + fn] = obj[fn];
            obj[fn] = function () {
              try {
                if (this.ctx && this.canvas) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
                if (this.context && this.canvas) this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
                if (Array.isArray(this.overlays)) {
                  this.overlays.forEach(ov => {
                    if (ov && ov.ctx && ov.canvas) ov.ctx.clearRect(0, 0, ov.canvas.width, ov.canvas.height);
                  });
                }
                if (this.texture) this.texture.needsUpdate = true;
              } catch (e) {}
            };
          }
        });
        if (typeof obj.visible === 'boolean' && obj._mxwlOrigVisible === undefined) {
          obj._mxwlOrigVisible = obj.visible;
          obj.visible = false;
        }
        if (obj.ctx && obj.canvas) {
          try { obj.ctx.clearRect(0, 0, obj.canvas.width, obj.canvas.height); } catch (e) {}
        }
        if (obj.context && obj.canvas) {
          try { obj.context.clearRect(0, 0, obj.canvas.width, obj.canvas.height); } catch (e) {}
        }
        if (obj.texture) {
          try { obj.texture.needsUpdate = true; } catch (e) {}
        }
        ['element', 'container', 'div', 'canvas'].forEach(prop => {
          const el = obj[prop];
          if (el && !isAddonUiNode(el) && el.style) {
            if (obj['_mxwlOrigVis_' + prop] === undefined) {
              obj['_mxwlOrigVis_' + prop] = { v: el.style.visibility || '', d: el.style.display || '' };
            }
            el.style.visibility = 'hidden';
            el.style.display = 'none';
          }
        });
        if (Array.isArray(obj.overlays)) {
          obj.overlays.forEach(ov => {
            if (!ov) return;
            if (ov.ctx && ov.canvas) {
              try { ov.ctx.clearRect(0, 0, ov.canvas.width, ov.canvas.height); } catch (e) {}
            }
            if (ov.element && !isAddonUiNode(ov.element) && ov.element.style) {
              if (ov._mxwlOrigDisp === undefined) ov._mxwlOrigDisp = { v: ov.element.style.visibility || '', d: ov.element.style.display || '' };
              ov.element.style.visibility = 'hidden';
              ov.element.style.display = 'none';
            }
          });
        }
      } else {
        drawMethods.forEach(fn => {
          const origKey = '_mxwlOrig_' + fn;
          if (obj[origKey]) {
            obj[fn] = obj[origKey];
            delete obj[origKey];
          }
        });
        if (obj._mxwlOrigVisible !== undefined) {
          obj.visible = obj._mxwlOrigVisible;
          delete obj._mxwlOrigVisible;
        }
        ['element', 'container', 'div', 'canvas'].forEach(prop => {
          const el = obj[prop];
          const orig = obj['_mxwlOrigVis_' + prop];
          if (el && el.style && orig) {
            el.style.visibility = orig.v;
            el.style.display = orig.d;
            delete obj['_mxwlOrigVis_' + prop];
          }
        });
        if (Array.isArray(obj.overlays)) {
          obj.overlays.forEach(ov => {
            if (ov && ov.element && ov.element.style && ov._mxwlOrigDisp) {
              ov.element.style.visibility = ov._mxwlOrigDisp.v;
              ov.element.style.display = ov._mxwlOrigDisp.d;
              delete ov._mxwlOrigDisp;
            }
          });
        }
        try {
          if (typeof obj.render === 'function') obj.render();
          else if (typeof obj.update === 'function') obj.update();
        } catch (e) {}
      }
    }

    function suppressGeofsBuiltinHud(hide) {
      try {
        ensureGeofsHudSuppressCss(hide);

        const ac = window.geofs && geofs.aircraft && geofs.aircraft.instance;

        // 1. GeoFS instruments registries (window.instruments, geofs.instruments, cockpitSetup & definition instruments)
        const stores = [
          window.instruments && window.instruments.instances,
          window.instruments && window.instruments.list,
          window.instruments && window.instruments.active,
          window.instruments && window.instruments.cockpit,
          window.geofs && geofs.instruments && geofs.instruments.instances,
          window.geofs && geofs.instruments && geofs.instruments.list,
          ac && ac.instruments,
          ac && ac.cockpitSetup && ac.cockpitSetup.instruments,
          ac && ac.definition && ac.definition.instruments,
        ];
        stores.forEach(store => {
          if (!store) return;
          const entries = Array.isArray(store)
            ? store.map((v, i) => [String(i), v])
            : Object.entries(store);
          entries.forEach(([key, inst]) => {
            if (isHudInstrumentObj(key, inst)) {
              suppressHudTargetObj(inst, hide);
            }
          });
        });

        // 2. Cockpit / aircraft setup parts with HUD canvas/instrument overlays (do NOT hide 3D structural frame)
        const partLists = [
          ac && ac.cockpitSetup && ac.cockpitSetup.parts,
          ac && ac.setup && ac.setup.parts,
          ac && ac.parts,
          ac && ac.definition && ac.definition.parts,
        ];
        partLists.forEach(parts => {
          if (!parts) return;
          const entries = Array.isArray(parts) ? parts.map((v, i) => [String(i), v]) : Object.entries(parts);
          entries.forEach(([key, part]) => {
            if (!part) return;
            const pName = String(key + ' ' + (part.name || '') + ' ' + (part.id || '')).toLowerCase();
            if (!pName.includes('hud') && !part.hud) return;
            if (part.instrument) suppressHudTargetObj(part.instrument, hide);
            if (part.canvas || part.ctx || part.context || part.texture || pName.includes('hudglass') || pName.includes('hud_')) {
              suppressHudTargetObj(part, hide);
            }
          });
        });

        // 3. Direct geofs.hud / ui.hud / fx.hud / instruments.hud references
        if (window.geofs && geofs.hud) suppressHudTargetObj(geofs.hud, hide);
        if (window.geofs && geofs.fx && geofs.fx.hud) suppressHudTargetObj(geofs.fx.hud, hide);
        if (window.ui && window.ui.hud) suppressHudTargetObj(window.ui.hud, hide);
        if (window.instruments && window.instruments.hud) suppressHudTargetObj(window.instruments.hud, hide);

        // 4. DOM HUD overlays inside GeoFS viewport/instrument layers (strictly preserve addon UI)
        const hudEls = document.querySelectorAll(
          '.geofs-hud, .geofs-hud-canvas, .geofs-hud-container, .geofs-instrument-hud, ' +
          '.geofs-cockpit-hud, [class*="geofs-hud"], [id*="geofs-hud"], ' +
          '.geofs-instruments [class*="hud"], .geofs-instruments [id*="hud"], ' +
          '.geofs-instruments [data-name*="hud"], .geofs-instruments [data-name*="HUD"], ' +
          '.geofs-overlay[class*="hud"], .geofs-overlay[id*="hud"], ' +
          'canvas[class*="hud"], canvas[id*="hud"], svg[class*="hud"], svg[id*="hud"]'
        );
        hudEls.forEach(el => {
          if (!el || isAddonUiNode(el)) return;
          if (hide) {
            if (el.dataset && el.dataset.mxwlOrigVis === undefined) {
              el.dataset.mxwlOrigVis = el.style.visibility || '';
              el.dataset.mxwlOrigDisp = el.style.display || '';
            }
            el.style.visibility = 'hidden';
            el.style.display = 'none';
          } else if (el.dataset && el.dataset.mxwlOrigVis !== undefined) {
            el.style.visibility = el.dataset.mxwlOrigVis;
            el.style.display = el.dataset.mxwlOrigDisp || '';
            delete el.dataset.mxwlOrigVis;
            delete el.dataset.mxwlOrigDisp;
          }
        });
      } catch (e) {}
    }

    // -- UI: DCS World F-16C / HMCS Full-Viewport Vector HUD Canvas --------
    const dcsHudCanvas = document.createElement('canvas');
    dcsHudCanvas.id = 'mxwl-dcs-hud-canvas';
    Object.assign(dcsHudCanvas.style, {
      position: 'fixed', top: '0', left: '0',
      width: '100vw', height: '100vh',
      pointerEvents: 'none', display: 'none',
      zIndex: '18',
    });
    document.body.appendChild(dcsHudCanvas);
    const hctx = dcsHudCanvas.getContext('2d');

    const HUD_THEMES = [
      {
        name: 'DAY', short: 'DAY',
        green: '#58D875', bright: '#83FF91', dim: '#398B51',
        amber: '#ffd24d', shoot: '#83FF91', danger: '#ff5c5c',
        shadow: 'rgba(0, 12, 4, 0.78)', strokeAlpha: 0.56, blur: 1.5, hiCon: false,
      },
      {
        name: 'HI-CON', short: 'HIC',
        green: '#83FF91', bright: '#c9ffd2', dim: '#58D875',
        amber: '#ffe066', shoot: '#b8ffc4', danger: '#ff6666',
        shadow: 'rgba(0, 10, 3, 0.94)', strokeAlpha: 0.88, blur: 2.5, hiCon: true,
      },
      {
        name: 'AMBER', short: 'AMB',
        green: '#ffb84d', bright: '#ffe18f', dim: '#b87a28',
        amber: '#ff7744', shoot: '#ffe89e', danger: '#ff5c5c',
        shadow: 'rgba(18, 8, 0, 0.84)', strokeAlpha: 0.65, blur: 1.8, hiCon: false,
      },
    ];

    let HUD_GREEN  = HUD_THEMES[0].green;
    let HUD_BRIGHT = HUD_THEMES[0].bright;
    let HUD_DIM    = HUD_THEMES[0].dim;
    let HUD_AMBER  = HUD_THEMES[0].amber;
    let HUD_SHOOT  = HUD_THEMES[0].shoot;
    let HUD_SHADOW = HUD_THEMES[0].shadow;
    let HUD_STROKE_ALPHA = HUD_THEMES[0].strokeAlpha;
    let HUD_HICON  = false;

    function applyActiveHudPalette() {
      const th = HUD_THEMES[hudThemeIdx] || HUD_THEMES[0];
      HUD_GREEN  = th.green;
      HUD_BRIGHT = th.bright;
      HUD_DIM    = th.dim;
      HUD_AMBER  = th.amber;
      HUD_SHOOT  = th.shoot;
      HUD_SHADOW = th.shadow;
      HUD_STROKE_ALPHA = th.strokeAlpha;
      HUD_HICON  = th.hiCon;
      const brt = Number.isFinite(hudBrightness) ? hudBrightness : 1.0;
      const shadowStr = HUD_HICON ? 'drop-shadow(0 0 1.4px rgba(0, 10, 3, 0.95))' : 'drop-shadow(0 0 0.7px rgba(0, 10, 3, 0.58))';
      dcsHudCanvas.style.opacity = String(brt < 1 ? Math.max(0.42, brt) : 1.0);
      dcsHudCanvas.style.filter = `brightness(${brt.toFixed(2)}) ${shadowStr}`;
      return th;
    }

    function drawHudText(text, x, y, align = 'left', size = 10.5, color = HUD_GREEN, bold = false) {
      hctx.save();
      hctx.font = `${bold ? '600 ' : '500 '}${size}px "Consolas", "Lucida Console", ui-monospace, monospace`;
      hctx.textAlign = align;
      hctx.textBaseline = 'middle';
      hctx.shadowColor = HUD_SHADOW;
      hctx.shadowBlur = HUD_HICON ? 2.5 : 1.5;
      hctx.lineWidth = HUD_HICON ? 2.4 : 1.6;
      hctx.strokeStyle = `rgba(0, 12, 4, ${HUD_STROKE_ALPHA})`;
      hctx.strokeText(text, x, y);
      hctx.fillStyle = color;
      hctx.fillText(text, x, y);
      hctx.restore();
    }

    function drawHudBoxedText(text, x, y, boxW, boxH, align = 'center', size = 11, color = HUD_BRIGHT) {
      hctx.save();
      const bx = align === 'left' ? x : align === 'right' ? x - boxW : x - boxW / 2;
      const by = y - boxH / 2;
      hctx.fillStyle = HUD_HICON ? 'rgba(0, 14, 5, 0.45)' : 'rgba(0, 14, 5, 0.14)';
      hctx.fillRect(bx, by, boxW, boxH);
      hctx.strokeStyle = color;
      hctx.lineWidth = 1.25;
      hctx.shadowColor = HUD_SHADOW;
      hctx.shadowBlur = 1.5;
      hctx.strokeRect(bx, by, boxW, boxH);
      drawHudText(text, bx + boxW / 2, y + 0.5, 'center', size, color, true);
      hctx.restore();
    }

    // -- EEGS Lead-Computing Gun Sight Helpers ------------------------------
    const BULLET_MUZZLE_MPS = 1050; // M61A1 20mm PGU-28 muzzle velocity

    function updateTargetKinematics(id, tLLA, nowMs) {
      if (!tLLA || !isValidLLA(tLLA.lat, tLLA.lon, tLLA.altMeters)) return null;
      const worldPos = Cesium.Cartesian3.fromDegrees(tLLA.lon, tLLA.lat, tLLA.altMeters);
      if (!isFiniteVec3(worldPos)) return null;

      let rec = tgtKinematics[id];
      if (!rec) {
        rec = {
          pos: worldPos.clone(),
          vx: 0, vy: 0, vz: 0,
          ts: nowMs,
        };
        tgtKinematics[id] = rec;
        return rec;
      }

      const dtS = (nowMs - rec.ts) / 1000;
      if (dtS >= 0.06) {
        const dx = worldPos.x - rec.pos.x;
        const dy = worldPos.y - rec.pos.y;
        const dz = worldPos.z - rec.pos.z;
        const rawSpd = Math.hypot(dx, dy, dz) / dtS;
        if (Number.isFinite(rawSpd) && rawSpd <= 950) {
          const rvX = dx / dtS;
          const rvY = dy / dtS;
          const rvZ = dz / dtS;
          const alpha = Math.min(0.45, Math.max(0.18, dtS * 2.5));
          rec.vx = rec.vx * (1 - alpha) + rvX * alpha;
          rec.vy = rec.vy * (1 - alpha) + rvY * alpha;
          rec.vz = rec.vz * (1 - alpha) + rvZ * alpha;
        }
        rec.pos = worldPos.clone();
        rec.ts = nowMs;
      }
      return rec;
    }

    function computeGunLeadPoint(targetId, tLLA, myOrigin, acFwd, ownSpdMps, nowMs) {
      try {
        if (!tLLA || !isFiniteVec3(myOrigin) || !acFwd) return null;
        const kin = updateTargetKinematics(targetId, tLLA, nowMs);
        if (!kin) return null;

        const T = Cesium.Cartesian3.fromDegrees(tLLA.lon, tLLA.lat, tLLA.altMeters);
        if (!isFiniteVec3(T)) return null;

        const ownVx = acFwd.fE.x * ownSpdMps;
        const ownVy = acFwd.fE.y * ownSpdMps;
        const ownVz = acFwd.fE.z * ownSpdMps;
        const upVec = safeNormalize(myOrigin, 0, 0, 1);

        let tof = Math.min(2.6, Cesium.Cartesian3.distance(myOrigin, T) / BULLET_MUZZLE_MPS);
        let aimX = T.x, aimY = T.y, aimZ = T.z;

        // 2-pass ballistic solver: target lead + ownship carry cancellation + gravity drop compensation
        for (let pass = 0; pass < 2; pass++) {
          const gDrop = 0.5 * 9.81 * tof * tof;
          aimX = T.x + (kin.vx - ownVx) * tof + upVec.x * gDrop;
          aimY = T.y + (kin.vy - ownVy) * tof + upVec.y * gDrop;
          aimZ = T.z + (kin.vz - ownVz) * tof + upVec.z * gDrop;
          const reqDist = Math.hypot(aimX - myOrigin.x, aimY - myOrigin.y, aimZ - myOrigin.z);
          tof = Math.max(0.05, Math.min(2.6, reqDist / BULLET_MUZZLE_MPS));
        }

        const scene = geofs.api.viewer && geofs.api.viewer.scene;
        const cam = scene && scene.camera;
        if (!scene || !cam || !isFiniteVec3(cam.position) || !isFiniteVec3(cam.direction)) return null;
        const tx = aimX - cam.position.x;
        const ty = aimY - cam.position.y;
        const tz = aimZ - cam.position.z;
        const mag = Math.hypot(tx, ty, tz) || 1;
        const dot = (tx * cam.direction.x + ty * cam.direction.y + tz * cam.direction.z) / mag;
        if (!Number.isFinite(dot) || dot <= 0.1) return null;

        const sp = Cesium.SceneTransforms.worldToWindowCoordinates(scene, new Cesium.Cartesian3(aimX, aimY, aimZ));
        return (sp && Number.isFinite(sp.x) && Number.isFinite(sp.y)) ? sp : null;
      } catch (e) { return null; }
    }

    function drawEegsFunnel(nose, hudScale, rollRad, gLoad, smoothedDriftDeg, hasLeadPipper) {
      const topY = nose.y + 14 * hudScale;
      const lenY = 126 * hudScale;
      const turnCurve = -Math.sin(rollRad) * Math.max(0, Math.min(8, gLoad - 1)) * 6.5 * hudScale
                        + smoothedDriftDeg * 1.2 * hudScale;

      hctx.save();
      hctx.globalAlpha = hasLeadPipper ? 0.36 : 0.85;
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.45;

      [-1, 1].forEach(side => {
        hctx.beginPath();
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          // Close target (t=0, ~300m) is wider wingspan; far target (t=1, ~900m) tapers narrower
          const halfSpan = (30 - 20 * t) * hudScale;
          const cx = nose.x + turnCurve * t * t;
          const x = cx + side * halfSpan;
          const y = topY + lenY * t;
          if (s === 0) hctx.moveTo(x, y);
          else hctx.lineTo(x, y);
        }
        hctx.stroke();
      });

      // Subtle 300m / 600m / 900m wingspan reference ticks on funnel edges
      [0.18, 0.52, 0.88].forEach(t => {
        const halfSpan = (30 - 20 * t) * hudScale;
        const cx = nose.x + turnCurve * t * t;
        const y = topY + lenY * t;
        hctx.beginPath();
        hctx.moveTo(cx - halfSpan - 4, y); hctx.lineTo(cx - halfSpan, y);
        hctx.moveTo(cx + halfSpan, y);     hctx.lineTo(cx + halfSpan + 4, y);
        hctx.stroke();
      });
      hctx.restore();
    }

    function drawEegsLeadPipper(pip, nose, distM, nowMs) {
      if (!pip) return;
      const inRange = distM <= 1150;
      const col = inRange ? HUD_BRIGHT : HUD_GREEN;
      const r = 14;

      hctx.save();
      hctx.strokeStyle = col;
      hctx.fillStyle = col;
      hctx.lineWidth = 1.5;

      // Subtle dashed tether from gun cross if pipper is offset
      const pDist = Math.hypot(pip.x - nose.x, pip.y - nose.y);
      if (pDist > 26) {
        hctx.save();
        hctx.strokeStyle = HUD_DIM;
        hctx.lineWidth = 1;
        hctx.setLineDash([3, 4]);
        hctx.beginPath();
        hctx.moveTo(nose.x, nose.y);
        hctx.lineTo(pip.x, pip.y);
        hctx.stroke();
        hctx.restore();
      }

      // Outer pipper circle + 4 cardinal ticks + center dot
      hctx.beginPath();
      hctx.arc(pip.x, pip.y, r, 0, Math.PI * 2);
      hctx.stroke();
      [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(a => {
        hctx.beginPath();
        hctx.moveTo(pip.x + Math.cos(a) * r, pip.y + Math.sin(a) * r);
        hctx.lineTo(pip.x + Math.cos(a) * (r + 4), pip.y + Math.sin(a) * (r + 4));
        hctx.stroke();
      });
      hctx.beginPath();
      hctx.arc(pip.x, pip.y, 2.2, 0, Math.PI * 2);
      hctx.fill();

      // Clock-sweep Range Arc (12 o'clock clockwise, full = 1.0 NM / 1852m, unwinds as you close)
      const rngFrac = Math.max(0.04, Math.min(1, distM / 1852));
      hctx.lineWidth = 2.2;
      hctx.beginPath();
      hctx.arc(pip.x, pip.y, r - 3.5, -Math.PI / 2, -Math.PI / 2 + rngFrac * Math.PI * 2);
      hctx.stroke();

      if (inRange) {
        drawHudText(`${Math.round(distM)}M`, pip.x + r + 7, pip.y, 'left', 10, HUD_SHOOT, true);
        if (Math.sin(nowMs / 130) > -0.2) {
          drawHudText('IN RNG', pip.x, pip.y - r - 9, 'center', 10, HUD_SHOOT, true);
        }
      }
      hctx.restore();
    }

    function drawAcmVerticalScanRails(nose, hudScale, nowMs) {
      const railHalfW = 14 * hudScale;
      const botY = nose.y + 8 * hudScale;
      const topY = nose.y - 84 * hudScale;
      const pulse = 0.65 + 0.35 * Math.sin(nowMs / 210);
      hctx.save();
      hctx.globalAlpha = pulse;
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.4;
      hctx.setLineDash([7, 5]);
      hctx.beginPath();
      hctx.moveTo(nose.x - railHalfW, botY); hctx.lineTo(nose.x - railHalfW, topY);
      hctx.moveTo(nose.x + railHalfW, botY); hctx.lineTo(nose.x + railHalfW, topY);
      hctx.stroke();
      hctx.setLineDash([]);
      hctx.beginPath();
      hctx.moveTo(nose.x - railHalfW, topY); hctx.lineTo(nose.x - railHalfW + 5, topY);
      hctx.moveTo(nose.x + railHalfW, topY); hctx.lineTo(nose.x + railHalfW - 5, topY);
      hctx.moveTo(nose.x - railHalfW, botY); hctx.lineTo(nose.x - railHalfW + 5, botY);
      hctx.moveTo(nose.x + railHalfW, botY); hctx.lineTo(nose.x + railHalfW - 5, botY);
      hctx.stroke();
      drawHudText('VS', nose.x, topY - 9, 'center', 9, HUD_BRIGHT, true);
      hctx.restore();
    }

    function drawStandardGunReticle(nose, hudScale, distM, hasTarget, nowMs) {
      const rOuter = Math.max(20, Math.min(34, 24 * hudScale));
      const rInner = Math.max(8, rOuter * 0.40);
      hctx.save();
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.fillStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.25;

      // Outer 18-mil circular aiming reticle
      hctx.beginPath();
      hctx.arc(nose.x, nose.y, rOuter, 0, Math.PI * 2);
      hctx.stroke();

      // 4 cardinal MIL reference stadia ticks
      [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(a => {
        hctx.beginPath();
        hctx.moveTo(nose.x + Math.cos(a) * (rOuter - 3), nose.y + Math.sin(a) * (rOuter - 3));
        hctx.lineTo(nose.x + Math.cos(a) * (rOuter + 5), nose.y + Math.sin(a) * (rOuter + 5));
        hctx.stroke();
      });

      // Inner 6-mil ring + precision center pip
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.05;
      hctx.beginPath();
      hctx.arc(nose.x, nose.y, rInner, 0, Math.PI * 2);
      hctx.stroke();

      hctx.beginPath();
      hctx.arc(nose.x, nose.y, 1.8, 0, Math.PI * 2);
      hctx.fill();

      // Dynamic range arc inside gun reticle when target is tracked within 1.0 NM
      if (hasTarget && Number.isFinite(distM)) {
        const rngFrac = Math.max(0.05, Math.min(1, distM / 1852));
        hctx.strokeStyle = distM <= 1150 ? HUD_SHOOT : HUD_BRIGHT;
        hctx.lineWidth = 2.0;
        hctx.beginPath();
        hctx.arc(nose.x, nose.y, rOuter - 3.5, -Math.PI / 2, -Math.PI / 2 + rngFrac * Math.PI * 2);
        hctx.stroke();
        if (distM <= 1150 && Math.sin(nowMs / 150) > -0.2) {
          drawHudText('IN RNG', nose.x, nose.y + rOuter + 11, 'center', 9.5, HUD_SHOOT, true);
        }
      }
      hctx.restore();
    }

    function readFlightTelemetry(ac, nowMs) {
      const vals = (window.geofs && geofs.animation && geofs.animation.values) || {};
      const kias = Number.isFinite(vals.kias) ? vals.kias : ((ac.trueSpeed || ac.groundSpeed || 0) * 1.94384);
      const mach = Number.isFinite(vals.mach) ? vals.mach : ((ac.trueSpeed || ac.groundSpeed || 0) / 340.3);
      const altFt = Number.isFinite(vals.altitude) ? vals.altitude : ((ac.llaLocation[2] || 0) * 3.28084);
      const aglFt = Number.isFinite(vals.haglFeet)
        ? vals.haglFeet
        : Math.max(0, ((ac.llaLocation[2] || 0) - getTerrainHeightM(ac.llaLocation[0], ac.llaLocation[1])) * 3.28084);
      const hdg = ((vals.heading360 ?? (ac.htr && ac.htr[0]) ?? 0) % 360 + 360) % 360;
      const vsFpm = Number.isFinite(vals.climbrate) ? vals.climbrate : 0;
      const gLoad = Number.isFinite(vals.loadFactor)
        ? vals.loadFactor
        : Number.isFinite(vals.gforce)
          ? vals.gforce
          : (ac.accZ != null ? ac.accZ / 9.81 : 1.0);

      let pitchDeg = (ac.htr && ac.htr[1]) ?? vals.pitch ?? 0;
      let rollRad  = -(((ac.htr && ac.htr[2]) ?? vals.roll ?? 0) * Math.PI) / 180;
      let fVecENU  = null;
      let rVecENU  = null;
      if (ac.object3d && ac.object3d.worldRotation) {
        const wr = ac.object3d.worldRotation;
        rVecENU = wr[0];
        fVecENU = wr[1];
        const uVecENU = wr[2];
        pitchDeg = (Math.asin(Math.max(-1, Math.min(1, fVecENU[2]))) * 180) / Math.PI;
        rollRad  = Math.atan2(-rVecENU[2], uVecENU[2]);
      }

      const groundSpdMps = Math.max(0, ac.groundSpeed || (kias / 1.94384));
      const vsMps = vsFpm * 0.00508;
      if (prevOwnLLA && prevOwnTs > 0 && nowMs - prevOwnTs >= 60) {
        const dtS = (nowMs - prevOwnTs) / 1000;
        const dN = (ac.llaLocation[0] - prevOwnLLA[0]) * 111320;
        const dE = (ac.llaLocation[1] - prevOwnLLA[1]) * 111320 * Math.cos((ac.llaLocation[0] * Math.PI) / 180);
        const hDist = Math.hypot(dE, dN);
        if (hDist / dtS > 8 && fVecENU && rVecENU) {
          const vE = dE / dtS;
          const vN = dN / dtS;
          const vFwd = vE * fVecENU[0] + vN * fVecENU[1];
          const vRgt = vE * rVecENU[0] + vN * rVecENU[1];
          const rawDrift = (Math.atan2(vRgt, Math.max(vFwd, 1)) * 180) / Math.PI;
          smoothedDriftDeg = smoothedDriftDeg * 0.8 + Math.max(-15, Math.min(15, rawDrift)) * 0.2;
        }
        prevOwnLLA = [ac.llaLocation[0], ac.llaLocation[1], ac.llaLocation[2]];
        prevOwnTs = nowMs;
      } else if (!prevOwnLLA) {
        prevOwnLLA = [ac.llaLocation[0], ac.llaLocation[1], ac.llaLocation[2]];
        prevOwnTs = nowMs;
      }

      const basis = getAircraftBasisECEF();
      let velDirECEF = basis ? basis.fE.clone() : null;
      if (basis && groundSpdMps > 10) {
        const slipRad = (smoothedDriftDeg * Math.PI) / 180;
        const fpaRad = Math.atan2(vsMps, groundSpdMps);
        const cosSlip = Math.cos(slipRad), sinSlip = Math.sin(slipRad);
        const hX = basis.fE.x * cosSlip + basis.rE.x * sinSlip;
        const hY = basis.fE.y * cosSlip + basis.rE.y * sinSlip;
        const hZ = basis.fE.z * cosSlip + basis.rE.z * sinSlip;
        const upE = safeNormalize(basis.origin, 0, 0, 1);
        const cosFpa = Math.cos(fpaRad), sinFpa = Math.sin(fpaRad);
        velDirECEF = safeNormalize(new Cesium.Cartesian3(
          hX * cosFpa + upE.x * sinFpa,
          hY * cosFpa + upE.y * sinFpa,
          hZ * cosFpa + upE.z * sinFpa
        ), basis.fE.x, basis.fE.y, basis.fE.z);
      }

      return {
        kias, mach, altFt, aglFt, hdg, vsFpm, gLoad,
        pitchDeg, rollRad, groundSpdMps, vsMps,
        driftDeg: smoothedDriftDeg, basis, velDirECEF,
      };
    }

    function computeHudCollimation(tel, W, H) {
      const cockpitMode = isCockpitCamera();
      const scene = geofs.api && geofs.api.viewer && geofs.api.viewer.scene;
      const cam = scene && scene.camera;
      const spNose = getNoseScreenPos();

      let pxPerDeg = Math.max(6.5, Math.min(18.0, H * 0.0135));
      if (cam && cam.frustum) {
        let fovy = cam.frustum.fovy;
        if (!Number.isFinite(fovy) && Number.isFinite(cam.frustum.fov)) {
          const aspect = W / Math.max(1, H);
          fovy = 2 * Math.atan(Math.tan(cam.frustum.fov * 0.5) / Math.max(0.5, aspect));
        }
        if (Number.isFinite(fovy) && fovy > 0.08 && fovy < 2.8) {
          const optPxPerDeg = (H / (2 * Math.tan(fovy * 0.5))) * (Math.PI / 180);
          if (Number.isFinite(optPxPerDeg)) {
            pxPerDeg = Math.max(5.5, Math.min(26.0, optPxPerDeg));
          }
        }
      }

      let screenRollRad = tel.rollRad;
      let spFpm = null;
      const basis = tel.basis;
      if (scene && basis && spNose) {
        try {
          const rad10 = (10 * Math.PI) / 180;
          const c10 = Math.cos(rad10), s10 = Math.sin(rad10);
          const up10World = new Cesium.Cartesian3(
            basis.origin.x + (basis.fE.x * c10 + basis.uE.x * s10) * 500000,
            basis.origin.y + (basis.fE.y * c10 + basis.uE.y * s10) * 500000,
            basis.origin.z + (basis.fE.z * c10 + basis.uE.z * s10) * 500000
          );
          const spUp10 = Cesium.SceneTransforms.worldToWindowCoordinates(scene, up10World);
          if (spUp10 && Number.isFinite(spUp10.x) && Number.isFinite(spUp10.y)) {
            const dx = spUp10.x - spNose.x;
            const dy = spUp10.y - spNose.y;
            const dist10 = Math.hypot(dx, dy);
            if (dist10 > 24 && dist10 < H * 0.65) {
              pxPerDeg = Math.max(5.5, Math.min(26.0, dist10 / 10));
              screenRollRad = Math.atan2(dx, -dy);
            }
          }
          if (tel.velDirECEF && tel.groundSpdMps > 12) {
            const fpmWorld = new Cesium.Cartesian3(
              basis.origin.x + tel.velDirECEF.x * 500000,
              basis.origin.y + tel.velDirECEF.y * 500000,
              basis.origin.z + tel.velDirECEF.z * 500000
            );
            const rawFpm = Cesium.SceneTransforms.worldToWindowCoordinates(scene, fpmWorld);
            if (rawFpm && Number.isFinite(rawFpm.x) && Number.isFinite(rawFpm.y)) {
              spFpm = rawFpm;
            }
          }
        } catch (e) {}
      }

      const hudScale = cockpitMode
        ? Math.max(0.84, Math.min(1.06, Math.min(W / 1366, H / 768)))
        : Math.max(0.90, Math.min(1.12, Math.min(W / 1366, H / 768)));

      const hudCX = cockpitMode && spNose ? spNose.x : W * 0.5;
      const hudCY = cockpitMode && spNose ? spNose.y : H * 0.45;
      const halfW = cockpitMode
        ? Math.min(205, Math.max(134, pxPerDeg * 12.6))
        : Math.min(235, Math.max(168, W * 0.17));
      const tapeH = Math.round((cockpitMode ? 156 : 182) * hudScale);

      const combHalfW = halfW + (cockpitMode ? 54 : 84);
      const combTop   = hudCY - Math.round((cockpitMode ? 142 : 162) * hudScale);
      const combBot   = hudCY + Math.round((cockpitMode ? 132 : 148) * hudScale);

      const hudGlassInView = !cockpitMode || (
        spNose &&
        spNose.x >= -combHalfW * 0.65 && spNose.x <= W + combHalfW * 0.65 &&
        spNose.y >= -110 && spNose.y <= H + 110
      );

      return {
        cockpitMode, hudGlassInView,
        hudCX, hudCY, halfW, tapeH, hudScale, pxPerDeg,
        screenRollRad, spNose, spFpm,
        combX: hudCX - combHalfW,
        combY: combTop,
        combW: combHalfW * 2,
        combH: Math.max(120, combBot - combTop),
      };
    }

    function renderDcsHud(nowMs) {
      if (!armed) return;
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation) return;

      const theme = applyActiveHudPalette();
      const W = window.innerWidth;
      const H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (dcsHudCanvas.width !== Math.round(W * dpr) || dcsHudCanvas.height !== Math.round(H * dpr)) {
        dcsHudCanvas.width = Math.round(W * dpr);
        dcsHudCanvas.height = Math.round(H * dpr);
      }
      hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hctx.clearRect(0, 0, W, H);

      const tel = readFlightTelemetry(ac, nowMs);
      const col = computeHudCollimation(tel, W, H);

      const nowEpochMs = Date.now();
      const m = activeMissile || getNextMissile();
      const cd = lastFireTime > 0 ? Math.max(0, Math.ceil((lastFireTime + FIRE_COOLDOWN - nowEpochMs) / 1000)) : 0;
      const targets = getAllTargets();
      const myLLA = ac.llaLocation;
      const isIrHobsCapable = weaponMode === 'missile' && Boolean(m && m.seeker === 'IR' && m.count > 0);
      const chaffActive = (nowEpochMs - lastChaffSpoofTs) < 3500;
      const flareActive = (nowEpochMs - lastFlareSpoofTs) < 2800;
      const gunModeActive = isAnyGunMode();

      // Off-boresight cockpit view (pilot turned head sideways/up/rear): hide cockpit glass HUD, transition cleanly to JHMCS
      if (!col.hudGlassInView) {
        const jCX = W * 0.5;
        const jCY = H * 0.44;
        const jR = 32;
        hctx.save();
        hctx.shadowColor = HUD_SHADOW;
        hctx.shadowBlur = HUD_HICON ? 2 : 3;

        hctx.strokeStyle = isIrHobsCapable ? HUD_BRIGHT : HUD_DIM;
        hctx.lineWidth = 1.15;
        hctx.setLineDash(lockedPlayer ? [] : [5, 5]);
        hctx.beginPath();
        hctx.arc(jCX, jCY, jR, 0, Math.PI * 2);
        hctx.stroke();
        hctx.setLineDash([]);
        hctx.beginPath();
        hctx.moveTo(jCX - 5, jCY); hctx.lineTo(jCX + 5, jCY);
        hctx.moveTo(jCX, jCY - 5); hctx.lineTo(jCX, jCY + 5);
        hctx.stroke();

        const jhmcsLbl = gunModeActive
          ? `JHMCS ${weaponMode === 'dogfight' ? 'DGFT' : 'GUN'}`
          : (isIrHobsCapable ? `JHMCS HOBS ${m.offBoresightDeg || 40}\u00B0` : 'JHMCS');
        drawHudText(jhmcsLbl, jCX, jCY + jR + 11, 'center', 9.5, HUD_DIM, true);
        drawHudText(`${Math.round(tel.kias)}  ${Math.round(tel.altFt)}`, jCX, jCY - jR - 11, 'center', 9.5, HUD_GREEN, true);

        if (!lockedPlayer) {
          targets.forEach(t => {
            const dM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
            if (dM > RANGE_M) return;
            const sp = getScreenPosFromLLA(t.lla);
            if (!isOnScreen(sp)) return;
            const offDeg = getTargetNoseAngleDeg(t.lla);
            const inHobs = isIrHobsCapable && offDeg <= (m.offBoresightDeg || 40);
            hctx.strokeStyle = inHobs ? HUD_BRIGHT : HUD_DIM;
            hctx.lineWidth = inHobs ? 1.3 : 1.05;
            hctx.beginPath();
            hctx.moveTo(sp.x, sp.y - 7);
            hctx.lineTo(sp.x + 7, sp.y);
            hctx.lineTo(sp.x, sp.y + 7);
            hctx.lineTo(sp.x - 7, sp.y);
            hctx.closePath();
            hctx.stroke();
            drawHudText((dM / 1852).toFixed(1), sp.x, sp.y + 13, 'center', 8.5, inHobs ? HUD_BRIGHT : HUD_DIM);
          });
        } else {
          const tLLA = getLivePosition(lockedPlayer.id) || getPlayerLLA(lockedPlayer.marker, lockedPlayer.id);
          if (tLLA) {
            const distM  = haversineM(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon);
            const distNM = distM / 1852;
            const lsp    = getScreenPosFromLLA(tLLA);
            if (lastLockDistM !== null && nowMs - lastLockSampleTs >= 120) {
              const dtS = (nowMs - lastLockSampleTs) / 1000;
              const rawKt = ((lastLockDistM - distM) / Math.max(dtS, 0.05)) * 1.94384;
              smoothedClosureKt = smoothedClosureKt * 0.75 + rawKt * 0.25;
              lastLockDistM = distM;
              lastLockSampleTs = nowMs;
            } else if (lastLockDistM === null) {
              lastLockDistM = distM;
              lastLockSampleTs = nowMs;
              smoothedClosureKt = Math.round(tel.kias * 0.8 + 150);
            }
            const dlz = computeDynamicDlz(m, myLLA, tel.mach, tLLA, smoothedClosureKt);
            const offDeg = getTargetNoseAngleDeg(tLLA);
            const seekerOk = !m || offDeg <= (m.offBoresightDeg || 45);
            const canShoot = weaponMode === 'missile' && distM <= dlz.rMaxM && cd === 0 && Boolean(m) && seekerOk;

            if (gunModeActive && distM <= 4500) {
              const acFwdOff = getAircraftForwardECEF();
              const gunPipOff = acFwdOff
                ? computeGunLeadPoint(lockedPlayer.id, tLLA, acFwdOff.origin, acFwdOff, Math.max(0, ac.trueSpeed || ac.groundSpeed || 0), nowMs)
                : null;
              if (gunPipOff && isOnScreen(gunPipOff)) {
                drawEegsLeadPipper(gunPipOff, { x: jCX, y: jCY }, distM, nowMs);
              }
            }
            if (isOnScreen(lsp)) {
              const boxHalf = 12;
              hctx.strokeStyle = HUD_BRIGHT;
              hctx.lineWidth = 1.4;
              hctx.strokeRect(lsp.x - boxHalf, lsp.y - boxHalf, boxHalf * 2, boxHalf * 2);
              if (canShoot && Math.sin(nowMs / 140) > -0.3) {
                hctx.beginPath();
                hctx.moveTo(lsp.x, lsp.y - 6);
                hctx.lineTo(lsp.x + 6, lsp.y);
                hctx.lineTo(lsp.x, lsp.y + 6);
                hctx.lineTo(lsp.x - 6, lsp.y);
                hctx.closePath();
                hctx.stroke();
              }
              drawHudText(
                `${distNM.toFixed(1)} ${lockedPlayer.callsign}`,
                lsp.x, lsp.y + boxHalf + 10, 'center', 9.5, HUD_GREEN, true
              );
              if (canShoot && Math.sin(nowMs / 150) > 0) {
                drawHudText(
                  isIrHobsCapable ? `SHOOT HOBS ${Math.round(offDeg)}\u00B0` : 'SHOOT',
                  lsp.x, lsp.y - boxHalf - 10, 'center', 9.5, HUD_SHOOT, true
                );
              }
            }
          }
        }
        if (rwrThreatAlert && Math.sin(nowMs / 180) > -0.35) {
          drawHudText(rwrThreatAlert.text, jCX, jCY - jR - 26, 'center', 10, rwrThreatAlert.color || '#ffaa33', true);
        }
        if (nowMs - lastGunHitFlashTs < 260) {
          drawHudText('HIT', jCX, jCY, 'center', 11, HUD_AMBER, true);
        }
        hctx.restore();
        return;
      }

      const {
        cockpitMode, hudCX, hudCY, halfW, tapeH, hudScale, pxPerDeg,
        screenRollRad, spNose, spFpm, combX, combY, combW, combH,
      } = col;
      const rollRad = screenRollRad;

      hctx.save();
      hctx.lineCap = 'round';
      hctx.lineJoin = 'round';
      hctx.shadowColor = HUD_SHADOW;
      hctx.shadowBlur = 1.5;

      // Cockpit mode: clip optical HUD symbology inside the physical HUD combiner glass aperture
      if (cockpitMode) {
        hctx.save();
        const cLen = 10;
        hctx.strokeStyle = HUD_DIM;
        hctx.globalAlpha = 0.35;
        hctx.lineWidth = 1.0;
        hctx.beginPath();
        hctx.moveTo(combX, combY + cLen); hctx.lineTo(combX, combY); hctx.lineTo(combX + cLen, combY);
        hctx.moveTo(combX + combW - cLen, combY); hctx.lineTo(combX + combW, combY); hctx.lineTo(combX + combW, combY + cLen);
        hctx.moveTo(combX, combY + combH - cLen); hctx.lineTo(combX, combY + combH); hctx.lineTo(combX + cLen, combY + combH);
        hctx.moveTo(combX + combW - cLen, combY + combH); hctx.lineTo(combX + combW, combY + combH); hctx.lineTo(combX + combW, combY + combH - cLen);
        hctx.stroke();
        hctx.restore();

        hctx.save();
        hctx.beginPath();
        hctx.rect(combX, combY, combW, combH);
        hctx.clip();
      }

      // -- 1. UPPER CENTER: HEADING TAPE & BANK ROLL ARC --------------------
      const hdgY = combY + Math.round(24 * hudScale);
      const hdgTapeW = Math.min(combW - 44, cockpitMode ? 172 : 210);
      hctx.save();
      hctx.beginPath();
      hctx.rect(hudCX - hdgTapeW / 2, hdgY - 18, hdgTapeW, 30);
      hctx.clip();

      const pxPerHdgDeg = cockpitMode ? 3.5 : 4.0;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.05;
      for (let offset = -26; offset <= 26; offset++) {
        const tickDeg = Math.round(tel.hdg) + offset;
        if (tickDeg % 5 !== 0) continue;
        const normDeg = ((tickDeg % 360) + 360) % 360;
        const x = hudCX + (tickDeg - tel.hdg) * pxPerHdgDeg;
        const isMajor = normDeg % 10 === 0;
        hctx.beginPath();
        hctx.moveTo(x, hdgY + 4);
        hctx.lineTo(x, hdgY + (isMajor ? 10 : 7));
        hctx.stroke();
        if (isMajor && Math.abs(x - hudCX) > 22) {
          drawHudText(String(Math.round(normDeg / 10)).padStart(2, '0'), x, hdgY - 3, 'center', 9, HUD_GREEN);
        }
      }
      hctx.restore();

      // Boxed Current Heading
      drawHudBoxedText(String(Math.round(tel.hdg) % 360).padStart(3, '0'), hudCX, hdgY - 5, 34, 15, 'center', 10);

      // Bank Scale Arc cleanly below Upper Heading Tape
      const arcCenterY = hdgY + 12;
      const arcR = cockpitMode ? 28 : 34;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.0;
      [-45, -30, -20, -10, 0, 10, 20, 30, 45].forEach(deg => {
        const a = Math.PI / 2 + (deg * Math.PI) / 180;
        const rIn = (deg === 0 || Math.abs(deg) === 30) ? arcR - 5 : arcR - 3;
        hctx.beginPath();
        hctx.moveTo(hudCX + Math.cos(a) * rIn, arcCenterY + Math.sin(a) * rIn);
        hctx.lineTo(hudCX + Math.cos(a) * arcR, arcCenterY + Math.sin(a) * arcR);
        hctx.stroke();
      });
      const bankA = Math.PI / 2 - rollRad;
      const bx = hudCX + Math.cos(bankA) * (arcR - 7);
      const by = arcCenterY + Math.sin(bankA) * (arcR - 7);
      hctx.beginPath();
      hctx.arc(bx, by, 1.8, 0, Math.PI * 2);
      hctx.fillStyle = HUD_BRIGHT;
      hctx.fill();

      // -- 2. COLLIMATED PITCH LADDER, 0 deg HORIZON & 3D VELOCITY FPM -------
      const ladderHalfClip = Math.max(54, Math.min(82, halfW * 0.48));
      const ladderClipTop  = Math.max(46, Math.min(76, hudCY - (hdgY + 46)));
      const ladderClipBot  = Math.round((cockpitMode ? 78 : 90) * hudScale);
      hctx.save();
      hctx.beginPath();
      hctx.rect(hudCX - ladderHalfClip, hudCY - ladderClipTop, ladderHalfClip * 2, ladderClipTop + ladderClipBot);
      hctx.clip();

      hctx.save();
      hctx.translate(hudCX, hudCY);
      hctx.rotate(-rollRad);
      hctx.translate(0, tel.pitchDeg * pxPerDeg);

      const spanDeg = Math.ceil((ladderClipTop + ladderClipBot) / Math.max(4, pxPerDeg)) + 10;
      const minStep = Math.floor((tel.pitchDeg - spanDeg) / 5) * 5;
      const maxStep = Math.ceil((tel.pitchDeg + spanDeg) / 5) * 5;
      const lblFont = 9;
      for (let deg = minStep; deg <= maxStep; deg += 5) {
        if (deg > 90 || deg < -90) continue;
        const y = -deg * pxPerDeg;
        if (deg === 0) {
          const hLim = Math.max(48, ladderHalfClip - 6);
          const hGap = 15 * hudScale;
          hctx.setLineDash([]);
          hctx.strokeStyle = HUD_BRIGHT;
          hctx.lineWidth = 1.35;
          hctx.beginPath();
          hctx.moveTo(-hLim, y + 4);
          hctx.lineTo(-hLim, y);
          hctx.lineTo(-hGap, y);
          hctx.moveTo(hGap, y);
          hctx.lineTo(hLim, y);
          hctx.lineTo(hLim, y + 4);
          hctx.stroke();
        } else {
          const isDive = deg < 0;
          const barW = Math.min(42, ladderHalfClip - 22) * hudScale;
          const gap = 15 * hudScale;
          const tip = isDive ? -5 : 5;
          hctx.strokeStyle = HUD_GREEN;
          hctx.lineWidth = 1.05;
          hctx.setLineDash(isDive ? [4, 4] : []);
          hctx.beginPath();
          hctx.moveTo(-barW, y + tip);
          hctx.lineTo(-barW, y);
          hctx.lineTo(-gap, y);
          hctx.moveTo(gap, y);
          hctx.lineTo(barW, y);
          hctx.lineTo(barW, y + tip);
          hctx.stroke();
          hctx.setLineDash([]);

          const lbl = deg > 0 ? `+${deg}` : String(deg);
          drawHudText(lbl, -barW - 3, y, 'right', lblFont, HUD_GREEN);
          drawHudText(lbl, barW + 3, y, 'left', lblFont, HUD_GREEN);
        }
      }
      hctx.restore();

      // 3D Optical Flight Path Marker / Velocity Vector (-o-)
      let fpmX = hudCX;
      let fpmY = hudCY;
      if (spFpm && tel.groundSpdMps > 12) {
        fpmX = Math.max(hudCX - ladderHalfClip + 14, Math.min(hudCX + ladderHalfClip - 14, spFpm.x));
        fpmY = Math.max(hudCY - ladderClipTop + 14, Math.min(hudCY + ladderClipBot - 14, spFpm.y));
      } else {
        const fpAngleDeg = tel.groundSpdMps > 10 ? (Math.atan2(tel.vsMps, tel.groundSpdMps) * 180) / Math.PI : tel.pitchDeg;
        const dPitchPx = Math.max(-ladderClipBot + 14, Math.min(ladderClipTop - 14, (tel.pitchDeg - fpAngleDeg) * pxPerDeg));
        const dDriftPx = Math.max(-ladderHalfClip + 14, Math.min(ladderHalfClip - 14, tel.driftDeg * pxPerDeg));
        const cR = Math.cos(rollRad), sR = Math.sin(rollRad);
        fpmX = hudCX + dDriftPx * cR - dPitchPx * sR;
        fpmY = hudCY + dDriftPx * sR + dPitchPx * cR;
      }
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.25;
      hctx.beginPath();
      hctx.arc(fpmX, fpmY, 4.2, 0, Math.PI * 2);
      hctx.moveTo(fpmX - 11, fpmY); hctx.lineTo(fpmX - 4.2, fpmY);
      hctx.moveTo(fpmX + 4.2, fpmY); hctx.lineTo(fpmX + 11, fpmY);
      hctx.moveTo(fpmX, fpmY - 4.2); hctx.lineTo(fpmX, fpmY - 9.5);
      hctx.stroke();

      // Fixed Aircraft Waterline / Boresight Datum (-v-)
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.25;
      hctx.beginPath();
      hctx.moveTo(hudCX - 10, hudCY);
      hctx.lineTo(hudCX - 3.5, hudCY);
      hctx.lineTo(hudCX, hudCY + 3.5);
      hctx.lineTo(hudCX + 3.5, hudCY);
      hctx.lineTo(hudCX + 10, hudCY);
      hctx.stroke();

      hctx.restore();

      // -- 3. LEFT COLUMN: AIRSPEED TAPE, MACH & G-LOAD ----------------------
      const spdX     = hudCX - halfW;
      const boxFont  = 10.5;
      const spdBoxW  = 38;
      const boxH     = 17;
      const tickFont = 9;
      const dataFont = 9.5;
      const subFont  = 9;

      hctx.save();
      hctx.beginPath();
      hctx.rect(spdX - 46, hudCY - tapeH / 2, 52, tapeH);
      hctx.clip();

      const pxPerKt = 2.1 * hudScale;
      const minKt = Math.floor((tel.kias - 55) / 10) * 10;
      const maxKt = Math.ceil((tel.kias + 55) / 10) * 10;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.05;

      for (let kt = minKt; kt <= maxKt; kt += 10) {
        if (kt < 0) continue;
        const y = hudCY - (kt - tel.kias) * pxPerKt;
        const isMajor = kt % 50 === 0 || kt % 20 === 0;
        hctx.beginPath();
        hctx.moveTo(spdX, y);
        hctx.lineTo(spdX - (isMajor ? 7 : 3.5), y);
        hctx.stroke();
        if (kt % 50 === 0 && Math.abs(y - hudCY) > 12) {
          drawHudText(String(kt), spdX - 9, y, 'right', tickFont);
        }
      }
      hctx.beginPath();
      hctx.moveTo(spdX, hudCY - tapeH / 2);
      hctx.lineTo(spdX, hudCY + tapeH / 2);
      hctx.stroke();
      hctx.restore();

      drawHudBoxedText(String(Math.round(tel.kias)).padStart(3, ' '), spdX - 5, hudCY, spdBoxW, boxH, 'right', boxFont);
      drawHudText('C', spdX + 4, hudCY, 'left', subFont, HUD_DIM);
      drawHudText(`G ${tel.gLoad.toFixed(1)}`, spdX - 5, hudCY - tapeH / 2 - 10, 'right', dataFont, Math.abs(tel.gLoad) >= 7.8 ? HUD_AMBER : HUD_BRIGHT, true);

      const leftBlockX = spdX - 4;
      const leftBlockY = hudCY + tapeH / 2 + 12;
      const rowStep = 13;
      drawHudText(`M ${tel.mach.toFixed(2)}`, leftBlockX, leftBlockY, 'right', dataFont);
      drawHudText('ARM', leftBlockX, leftBlockY + rowStep, 'right', subFont, HUD_BRIGHT, true);

      // -- 4. RIGHT COLUMN: ALTITUDE TAPE, RADAR ALT & VERTICAL SPEED --------
      const altX = hudCX + halfW;
      const altBoxW = 44;
      hctx.save();
      hctx.beginPath();
      hctx.rect(altX - 4, hudCY - tapeH / 2, 54, tapeH);
      hctx.clip();

      const pxPerFt = 0.14 * hudScale;
      const minAlt = Math.floor((tel.altFt - 750) / 100) * 100;
      const maxAlt = Math.ceil((tel.altFt + 750) / 100) * 100;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.05;

      for (let ft = minAlt; ft <= maxAlt; ft += 100) {
        const y = hudCY - (ft - tel.altFt) * pxPerFt;
        const isMajor = ft % 500 === 0;
        hctx.beginPath();
        hctx.moveTo(altX, y);
        hctx.lineTo(altX + (isMajor ? 7 : 3.5), y);
        hctx.stroke();
        if (isMajor && Math.abs(y - hudCY) > 12) {
          drawHudText((ft / 1000).toFixed(1), altX + 9, y, 'left', tickFont);
        }
      }
      hctx.beginPath();
      hctx.moveTo(altX, hudCY - tapeH / 2);
      hctx.lineTo(altX, hudCY + tapeH / 2);
      hctx.stroke();
      hctx.restore();

      drawHudBoxedText(String(Math.round(tel.altFt)), altX + 5, hudCY, altBoxW, boxH, 'left', boxFont);

      const cmsStatus = chaffActive && flareActive ? 'CHAF/FLR'
        : chaffActive ? 'CHAF'
        : flareActive ? 'FLR'
        : `${theme.short} ${Math.round(hudBrightness * 100)}%`;
      drawHudText(
        cmsStatus,
        altX + 5,
        hudCY - tapeH / 2 - 10,
        'left',
        subFont,
        (chaffActive || flareActive) ? HUD_AMBER : HUD_DIM,
        true
      );

      let nearby = 0;
      targets.forEach(t => {
        if (haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon) <= RANGE_M) nearby++;
      });

      const rightBlockX = altX + 5;
      const rightBlockY = hudCY + tapeH / 2 + 12;
      drawHudText(`R ${String(Math.round(tel.aglFt)).padStart(4, ' ')}`, rightBlockX, rightBlockY, 'left', dataFont);
      drawHudText(`VS ${tel.vsFpm >= 0 ? '+' : ''}${Math.round(tel.vsFpm)}`, rightBlockX, rightBlockY + rowStep, 'left', subFont, HUD_DIM);
      drawHudText(`TGT ${nearby}`, rightBlockX, rightBlockY + rowStep * 2, 'left', subFont, nearby > 0 ? HUD_BRIGHT : HUD_DIM);

      // -- 5. NOSE GUN / BORESIGHT CROSS (+) ---------------------------------
      const nose = cockpitMode ? spNose : (spNose || nosePos);
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.25;
      hctx.beginPath();
      hctx.moveTo(nose.x - 6, nose.y); hctx.lineTo(nose.x - 2, nose.y);
      hctx.moveTo(nose.x + 2, nose.y); hctx.lineTo(nose.x + 6, nose.y);
      hctx.moveTo(nose.x, nose.y - 6); hctx.lineTo(nose.x, nose.y - 2);
      hctx.moveTo(nose.x, nose.y + 2); hctx.lineTo(nose.x, nose.y + 6);
      hctx.stroke();

      // -- 6. ACTIVE WEAPON MODE SYMBOLOGY (ONLY ACTIVE MODE SHOWN) ----------
      if (!lockedPlayer) {
        targets.forEach(t => {
          const dM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
          if (dM > RANGE_M) return;
          const sp = getScreenPosFromLLA(t.lla);
          if (!isOnScreen(sp)) return;
          const dNM = (dM / 1852).toFixed(1);
          hctx.save();
          hctx.strokeStyle = HUD_DIM;
          hctx.lineWidth = 1.05;
          hctx.beginPath();
          hctx.moveTo(sp.x, sp.y - 6);
          hctx.lineTo(sp.x + 6, sp.y);
          hctx.lineTo(sp.x, sp.y + 6);
          hctx.lineTo(sp.x - 6, sp.y);
          hctx.closePath();
          hctx.stroke();
          drawHudText(dNM, sp.x, sp.y + 11, 'center', 8.5, HUD_DIM);
          hctx.restore();
        });

        if (weaponMode === 'gun') {
          // Mode 2: Standard Gun Reticle ONLY
          drawStandardGunReticle(nose, hudScale, null, false, nowMs);
        } else if (weaponMode === 'dogfight') {
          // Mode 3: Dogfight Vertical Gun Mode (triangular EEGS funnel + VS scan rails)
          drawAcmVerticalScanRails(nose, hudScale, nowMs);
          drawEegsFunnel(nose, hudScale, rollRad, tel.gLoad, tel.driftDeg, false);
        } else {
          // Mode 1: Missile Mode ONLY (VS rails or BORE scanning circle)
          if (acmMode === 'VS') {
            drawAcmVerticalScanRails(nose, hudScale, nowMs);
          } else {
            const acmR = 34 * hudScale;
            const pulse = 0.65 + 0.35 * Math.sin(nowMs / 240);
            hctx.save();
            hctx.globalAlpha = pulse;
            hctx.strokeStyle = HUD_GREEN;
            hctx.lineWidth = 1.15;
            hctx.setLineDash([5, 4]);
            hctx.beginPath();
            hctx.arc(nose.x, nose.y, acmR, 0, Math.PI * 2);
            hctx.stroke();
            hctx.setLineDash([]);
            [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(a => {
              hctx.beginPath();
              hctx.moveTo(nose.x + Math.cos(a) * acmR, nose.y + Math.sin(a) * acmR);
              hctx.lineTo(nose.x + Math.cos(a) * (acmR + 5), nose.y + Math.sin(a) * (acmR + 5));
              hctx.stroke();
            });
            hctx.restore();
          }
        }
      } else {
        const tLLA = getLivePosition(lockedPlayer.id) || getPlayerLLA(lockedPlayer.marker, lockedPlayer.id);
        if (tLLA) {
          const distM  = haversineM(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon);
          const distNM = distM / 1852;
          const lsp    = getScreenPosFromLLA(tLLA);

          if (lastLockDistM !== null && nowMs - lastLockSampleTs >= 120) {
            const dtS = (nowMs - lastLockSampleTs) / 1000;
            const rawKt = ((lastLockDistM - distM) / Math.max(dtS, 0.05)) * 1.94384;
            smoothedClosureKt = smoothedClosureKt * 0.75 + rawKt * 0.25;
            lastLockDistM = distM;
            lastLockSampleTs = nowMs;
          } else if (lastLockDistM === null) {
            lastLockDistM = distM;
            lastLockSampleTs = nowMs;
            smoothedClosureKt = Math.round(tel.kias * 0.8 + 150);
          }

          if (gunModeActive) {
            const acFwd = getAircraftForwardECEF();
            const gunPip = (distM <= 4500 && acFwd)
              ? computeGunLeadPoint(lockedPlayer.id, tLLA, acFwd.origin, acFwd, Math.max(0, ac.trueSpeed || ac.groundSpeed || 0), nowMs)
              : null;

            if (weaponMode === 'gun') {
              drawStandardGunReticle(nose, hudScale, distM, true, nowMs);
            } else {
              drawEegsFunnel(nose, hudScale, rollRad, tel.gLoad, tel.driftDeg, Boolean(gunPip));
            }
            if (gunPip && isOnScreen(gunPip)) {
              drawEegsLeadPipper(gunPip, nose, distM, nowMs);
            }

            if (lsp) {
              const boxHalf = 11;
              hctx.save();
              hctx.strokeStyle = distM <= 1150 ? HUD_BRIGHT : HUD_GREEN;
              hctx.lineWidth = 1.4;
              hctx.strokeRect(lsp.x - boxHalf, lsp.y - boxHalf, boxHalf * 2, boxHalf * 2);
              hctx.restore();

              const rngTag = distM < 1852 ? `${Math.round(distM)}M` : `${distNM.toFixed(1)}NM`;
              drawHudText(`${rngTag} ${lockedPlayer.callsign}`, lsp.x, lsp.y + boxHalf + 9, 'center', 9, HUD_GREEN, true);
            }

            // Compact Gun Target Telemetry cleanly inside right glass beside ALT tape
            const gunInfoX = altX - 10;
            const gunInfoY = hudCY - 42 * hudScale;
            const tBrg = Math.round(calcBearingDeg(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon));
            drawHudText(
              distM < 1852 ? `${Math.round(distM)}M` : `${distNM.toFixed(1)}NM`,
              gunInfoX, gunInfoY, 'right', subFont, distM <= 1150 ? HUD_SHOOT : HUD_BRIGHT, true
            );
            drawHudText(`C${smoothedClosureKt >= 0 ? '+' : ''}${Math.round(smoothedClosureKt)}`, gunInfoX, gunInfoY + 11, 'right', subFont);
            drawHudText(`${String(tBrg).padStart(3, '0')}\u00B0`, gunInfoX, gunInfoY + 22, 'right', subFont, HUD_DIM);
          } else {
            // Mode 1: MISSILE MODE ONLY (Dynamic DLZ inside glass, ASE, TD Box, Pitbull)
            const dlz = computeDynamicDlz(m, myLLA, tel.mach, tLLA, smoothedClosureKt);
            const offDeg = getTargetNoseAngleDeg(tLLA);
            const seekerInFov = !m || offDeg <= (m.offBoresightDeg || 35) || Boolean(lockedViaRadar);
            const inMaxRng = distM <= dlz.rMaxM;
            const inNeZone = distM <= dlz.rNeM && distM >= dlz.rMinM;
            const canShoot = inMaxRng && distM >= dlz.rMinM && cd === 0 && Boolean(m) && seekerInFov;

            const aseR = (cockpitMode ? 44 : 56) * hudScale;
            hctx.strokeStyle = inNeZone ? HUD_BRIGHT : HUD_GREEN;
            hctx.lineWidth = inNeZone ? 1.45 : 1.15;
            hctx.beginPath();
            hctx.arc(nose.x, nose.y, aseR, 0, Math.PI * 2);
            hctx.stroke();

            drawHudText(
              distNM < 10 ? distNM.toFixed(1) : String(Math.round(distNM)),
              nose.x,
              nose.y - 14 * hudScale,
              'center',
              9.5,
              HUD_GREEN,
              true
            );

            if (lsp) {
              const dx = lsp.x - nose.x;
              const dy = lsp.y - nose.y;
              const sDist = Math.hypot(dx, dy) || 1;
              const ux = dx / sDist;
              const uy = dy / sDist;

              const steerDist = Math.min(aseR - 7, sDist * 0.45);
              hctx.beginPath();
              hctx.arc(nose.x + ux * steerDist, nose.y + uy * steerDist, 3.0, 0, Math.PI * 2);
              hctx.fillStyle = HUD_BRIGHT;
              hctx.fill();

              const rx = nose.x + ux * aseR;
              const ry = nose.y + uy * aseR;
              hctx.save();
              hctx.translate(rx, ry);
              hctx.rotate(Math.atan2(uy, ux));
              hctx.beginPath();
              hctx.moveTo(4, 0); hctx.lineTo(0, 3); hctx.lineTo(-4, 0); hctx.lineTo(0, -3); hctx.closePath();
              hctx.strokeStyle = HUD_BRIGHT;
              hctx.stroke();
              hctx.restore();

              if (sDist > aseR + 14) {
                hctx.save();
                hctx.strokeStyle = HUD_DIM;
                hctx.lineWidth = 1;
                hctx.setLineDash([4, 4]);
                hctx.beginPath();
                hctx.moveTo(nose.x + ux * (aseR + 4), nose.y + uy * (aseR + 4));
                hctx.lineTo(lsp.x - ux * 13, lsp.y - uy * 13);
                hctx.stroke();
                hctx.restore();
              }

              const boxHalf = 11;
              hctx.save();
              hctx.strokeStyle = HUD_BRIGHT;
              hctx.lineWidth = 1.45;
              hctx.strokeRect(lsp.x - boxHalf, lsp.y - boxHalf, boxHalf * 2, boxHalf * 2);
              if (canShoot && Math.sin(nowMs / 140) > -0.3) {
                hctx.beginPath();
                hctx.moveTo(lsp.x, lsp.y - 5.5);
                hctx.lineTo(lsp.x + 5.5, lsp.y);
                hctx.lineTo(lsp.x, lsp.y + 5.5);
                hctx.lineTo(lsp.x - 5.5, lsp.y);
                hctx.closePath();
                hctx.stroke();
              }
              hctx.restore();

              drawHudText(
                `${distNM.toFixed(1)} ${lockedPlayer.callsign}`,
                lsp.x, lsp.y + boxHalf + 9, 'center', 9, HUD_GREEN, true
              );
            }

            // Dynamic Launch Zone (DLZ) inside right HUD combiner just left of Altitude Tape
            const dlzX = altX - 12;
            const dlzTop = hudCY - 58 * hudScale;
            const dlzH = 112 * hudScale;
            const dlzScaleM = Math.max(RANGE_M, dlz.rMaxM * 1.15);
            const toDlzY = (meters) => {
              const f = Math.max(0, Math.min(1, meters / dlzScaleM));
              return dlzTop + dlzH - f * dlzH;
            };
            const rMaxY = toDlzY(dlz.rMaxM);
            const rNeY  = toDlzY(dlz.rNeM);
            const rMinY = toDlzY(dlz.rMinM);
            const tgtY  = toDlzY(distM);

            hctx.strokeStyle = HUD_GREEN;
            hctx.lineWidth = 1.2;
            hctx.beginPath();
            hctx.moveTo(dlzX, dlzTop); hctx.lineTo(dlzX, dlzTop + dlzH);
            hctx.moveTo(dlzX - 6, rMaxY); hctx.lineTo(dlzX, rMaxY);
            hctx.moveTo(dlzX - 6, rMinY); hctx.lineTo(dlzX, rMinY);
            hctx.stroke();
            if (rMinY > rNeY + 2) {
              hctx.strokeRect(dlzX - 6, rNeY, 6, rMinY - rNeY);
            }

            hctx.beginPath();
            hctx.moveTo(dlzX - 1, tgtY);
            hctx.lineTo(dlzX - 7, tgtY - 3.5);
            hctx.lineTo(dlzX - 7, tgtY + 3.5);
            hctx.closePath();
            hctx.fillStyle = inNeZone ? HUD_BRIGHT : HUD_GREEN;
            hctx.fill();

            const activeFlight = activeFlights.find(f => f.targetId === lockedPlayer.id) || activeFlights[activeFlights.length - 1];
            const estAvgSpd = Math.max(380, ((m && m.maxMach) || 3.5) * 310 * 0.72);
            const estTti = Math.max(1, Math.round(distM / estAvgSpd));
            let ttiLabel = `T${estTti}`;
            let ttiColor = HUD_GREEN;
            if (activeFlight) {
              if (activeFlight.fox === 3) {
                if (activeFlight.isPitbull) {
                  ttiLabel = `A${String(activeFlight.remainingSec).padStart(2, '0')}`;
                  ttiColor = HUD_BRIGHT;
                } else {
                  const secToPitbull = Math.max(1, Math.round(activeFlight.distToPitbullM / Math.max(activeFlight.speedMps, 200)));
                  ttiLabel = `T${String(secToPitbull).padStart(2, '0')}>A${String(activeFlight.remainingSec).padStart(2, '0')}`;
                  ttiColor = HUD_AMBER;
                }
              } else {
                ttiLabel = `F${String(activeFlight.remainingSec).padStart(2, '0')}`;
              }
            } else if (m && m.fox === 3 && m.pitbullM > 0) {
              const estActiveSec = Math.max(1, Math.round(Math.max(0, distM - m.pitbullM) / estAvgSpd));
              ttiLabel = distM <= m.pitbullM ? `A${estTti}` : `T${estActiveSec}>${estTti}`;
            }

            const tBrg = Math.round(calcBearingDeg(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon));
            drawHudText(`${distNM.toFixed(1)} ${dlz.aspectTag}`, dlzX - 9, tgtY, 'right', 8.5, HUD_GREEN, true);
            drawHudText(`${smoothedClosureKt >= 0 ? '+' : ''}${Math.round(smoothedClosureKt)}`, dlzX - 2, dlzTop - 9, 'right', 8.5);
            drawHudText(`${ttiLabel} ${String(tBrg).padStart(3, '0')}\u00B0`, dlzX - 2, dlzTop + dlzH + 10, 'right', 8.5, ttiColor, true);

            if (canShoot && Math.sin(nowMs / 150) > 0) {
              drawHudText(inNeZone ? 'SHOOT RTR' : 'SHOOT', nose.x, nose.y + aseR + 11, 'center', 10.5, HUD_SHOOT, true);
            }
          }
        } else if (weaponMode === 'gun') {
          drawStandardGunReticle(nose, hudScale, null, false, nowMs);
        } else if (weaponMode === 'dogfight') {
          drawEegsFunnel(nose, hudScale, rollRad, tel.gLoad, tel.driftDeg, false);
        }
      }

      // -- 7. LOWER CENTER: ACTIVE WEAPON MODE, STORE / AMMO & REAL WARNINGS --
      const botY = combY + combH - Math.round(30 * hudScale);
      let modeStatusLine = '';
      let modeStatusCol  = HUD_BRIGHT;
      let warnLine = '';
      let warnCol  = HUD_AMBER;

      if (weaponMode === 'missile') {
        const readyTag = !m ? 'NO MSL' : (cd > 0 ? `WAIT ${cd}S` : 'RDY');
        modeStatusLine = m ? `MSL  ${m.count} ${m.name}  ${readyTag}` : 'MSL  0 NONE  NO MSL';
        modeStatusCol = !m ? theme.danger : (cd > 0 ? HUD_AMBER : HUD_BRIGHT);
        if (loadout.length > 1) {
          const rackStr = loadout.map((s, idx) => (idx === activeSlotIdx ? `[${s.name}:${s.count}]` : `${s.name}:${s.count}`)).join(' ');
          drawHudText(rackStr, hudCX, botY + 12, 'center', 8.5, HUD_DIM);
        } else {
          drawHudText(`FOX${m ? (m.fox || 3) : '-'} / ${acmMode}`, hudCX, botY + 12, 'center', 8.5, HUD_DIM);
        }
        if (!m) {
          warnLine = 'NO MSL';
          warnCol = theme.danger;
        } else if (cd > 0) {
          warnLine = `WAIT ${cd}S`;
          warnCol = HUD_AMBER;
        }
      } else {
        const ammoStr = CONTROLS.unlimitedGunAmmo ? 'INF' : String(gunAmmoRemaining).padStart(3, '0');
        const modeTag = weaponMode === 'dogfight' ? 'DGFT V-GUN' : 'GUN STD';
        modeStatusLine = `${modeTag}  20MM ${ammoStr}`;
        if (!CONTROLS.unlimitedGunAmmo && gunAmmoRemaining <= 0) {
          modeStatusCol = theme.danger;
          warnLine = 'AMMO EMPTY';
          warnCol = theme.danger;
        } else if (!CONTROLS.unlimitedGunAmmo && gunAmmoRemaining <= 120) {
          modeStatusCol = HUD_AMBER;
          warnLine = 'LOW AMMO';
          warnCol = HUD_AMBER;
        }
        drawHudText(
          weaponMode === 'dogfight' ? 'EEGS + VS SCAN' : 'EEGS MIL RETICLE',
          hudCX, botY + 12, 'center', 8.5, HUD_DIM
        );
      }
      drawHudText(modeStatusLine, hudCX, botY, 'center', 10, modeStatusCol, true);

      if (warnLine) {
        drawHudText(warnLine, hudCX, botY - 13, 'center', 9.5, warnCol, true);
      }

      // Active Fox-3 Pitbull banner even if shooter cranks/unlocks
      if (!lockedPlayer && activeFlights.length > 0) {
        const latest = activeFlights[activeFlights.length - 1];
        if (latest.fox === 3 && latest.isPitbull) {
          drawHudText(`PITBULL A${String(latest.remainingSec).padStart(2, '0')}`, hudCX, hudCY - 36 * hudScale, 'center', 10, HUD_SHOOT, true);
        }
      }

      // Real RWR / Threat Warning inside upper/lower warning zone (Zero fake alerts)
      if (rwrThreatAlert && Math.sin(nowMs / 180) > -0.35) {
        drawHudText(
          rwrThreatAlert.text,
          hudCX,
          hudCY + Math.round(52 * hudScale),
          'center',
          9.5,
          rwrThreatAlert.color || '#ffaa33',
          true
        );
      }

      // 20mm Hit Confirmation Flash on Gun Cross
      if (nowMs - lastGunHitFlashTs < 260) {
        hctx.save();
        hctx.strokeStyle = HUD_AMBER;
        hctx.lineWidth = 1.6;
        hctx.beginPath();
        hctx.moveTo(nose.x - 8, nose.y - 8); hctx.lineTo(nose.x - 3, nose.y - 3);
        hctx.moveTo(nose.x + 8, nose.y - 8); hctx.lineTo(nose.x + 3, nose.y - 3);
        hctx.moveTo(nose.x - 8, nose.y + 8); hctx.lineTo(nose.x - 3, nose.y + 3);
        hctx.moveTo(nose.x + 8, nose.y + 8); hctx.lineTo(nose.x + 3, nose.y + 3);
        hctx.stroke();
        drawHudText('HIT', nose.x + 11, nose.y - 6, 'left', 9, HUD_AMBER, true);
        hctx.restore();
      }

      // Cockpit Safety Warnings ("PULL UP" / "OVER G" + Betty Voice)
      if (ac.airborne && tel.aglFt > 25 && tel.aglFt < 600 && tel.vsFpm < -1400) {
        if (Math.sin(nowMs / 110) > -0.2) {
          drawHudText('PULL UP', hudCX, hudCY - 24 * hudScale, 'center', 12, theme.danger, true);
        }
        speakBetty('Pull up', 4200);
      } else if (Math.abs(tel.gLoad) >= 7.8) {
        if (Math.sin(nowMs / 110) > -0.2) {
          drawHudText('OVER G', hudCX, hudCY - 24 * hudScale, 'center', 11, HUD_AMBER, true);
        }
        speakBetty('Over G', 4200);
      }

      if (cockpitMode) {
        hctx.restore(); // End cockpit combiner glass clip
      }

      // Crisp bottom-edge keyhint strip outside cockpit combiner glass
      const hintStr = buildControlsHint(true);
      const hintY = H - 15;
      hctx.save();
      hctx.font = '600 9.5px "Consolas", "Lucida Console", ui-monospace, monospace';
      const hintW = Math.min(W - 24, hctx.measureText(hintStr).width + 20);
      hctx.fillStyle = 'rgba(0, 12, 4, 0.56)';
      hctx.fillRect(W * 0.5 - hintW / 2, hintY - 8, hintW, 16);
      hctx.restore();
      drawHudText(hintStr, W * 0.5, hintY, 'center', 9.5, HUD_BRIGHT, true);

      hctx.restore();
    }

    // -- UI: Loadout panel (toggled ONLY via [I] key; upper-right empty slot) -
    const armPanel = document.createElement('div');
    Object.assign(armPanel.style, {
      position: 'fixed', top: '115px', right: '16px', left: 'auto',
      transform: 'none',
      background: 'rgba(0, 12, 4, 0.94)', border: '1px solid #6bff85',
      color: '#6bff85',
      fontFamily: '"Consolas", "Lucida Console", monospace',
      fontSize: '12px', padding: '12px 16px',
      zIndex: '30', display: 'none', minWidth: '300px',
      pointerEvents: 'auto',
      textShadow: '0 0 6px rgba(107,255,133,0.35)',
    });
    // Prevent typing 0-9 / arrows / wheel inside loadout inputs from changing GeoFS throttle or radar
    ['keydown', 'keypress', 'keyup', 'wheel'].forEach(evt => {
      armPanel.addEventListener(evt, e => {
        if (evt === 'keydown') {
          const tag = document.activeElement && document.activeElement.tagName;
          if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
            if (matchKey(e.key, CONTROLS.loadoutToggleKey) || e.key === 'Escape') {
              e.preventDefault();
              toggleLoadoutPanel();
            }
          }
        }
        e.stopPropagation();
      }, false);
    });
    document.body.appendChild(armPanel);

    let draftLoadout = [];

    function syncDraftFromDom() {
      draftLoadout.forEach((slot, si) => {
        const nameEl = document.getElementById(`ls-name-${si}`);
        const cntEl  = document.getElementById(`ls-cnt-${si}`);
        if (nameEl) {
          const def = MISSILE_DEFS.find(m => m.name === nameEl.value);
          if (def) Object.assign(slot, def);
        }
        if (cntEl) {
          slot.count = Math.max(0, parseInt(cntEl.value, 10) || 0);
        }
      });
    }

    function applyCleanMissileFree() {
      loadout = [];
      draftLoadout = [];
      activeSlotIdx = 0;
      activeMissile = null;
      rebuildHardpointModels();
      if (document.activeElement && armPanel.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      armPanel.style.display = 'none';
      showNotif('CLEAN AIRCRAFT - MISSILE FREE', '#6bff85');
    }

    function renderArmPanel() {
      const cfg = getHPConfig();
      if (!cfg) return;
      const maxM = cfg.maxMissiles;
      const maxT = cfg.maxTypes;
      const used = totalMissiles(draftLoadout);

      let html = `<div id="ls-header" style="margin-bottom:10px;letter-spacing:1px;font-size:13px">[LOADOUT] ${used}/${maxM} | MAX ${maxT} TYPES</div>`;

      draftLoadout.forEach((slot, si) => {
        html += `<div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">`;
        html += `<select id="ls-name-${si}" style="background:#001a00;border:1px solid #33ff66;color:#33ff66;font-size:11px;padding:3px;flex:1">`;
        MISSILE_DEFS.forEach(m => {
          html += `<option value="${m.name}" ${m.name === slot.name ? 'selected' : ''}>${m.name}</option>`;
        });
        html += `</select>`;
        html += `<input id="ls-cnt-${si}" type="number" min="0" max="${maxM}" value="${slot.count}"
          style="width:44px;background:#001a00;border:1px solid #33ff66;color:#33ff66;font-size:11px;padding:3px;text-align:center">`;
        html += `<button id="ls-del-${si}" style="background:#001a00;border:1px solid #ff4444;color:#ff4444;font-size:10px;padding:2px 8px;cursor:pointer">X</button>`;
        html += `</div>`;
      });

      html += `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">`;
      if (draftLoadout.length < maxT) {
        html += `<button id="ls-add" style="background:#001a00;border:1px solid #33ff66;color:#33ff66;font-size:10px;padding:3px 10px;cursor:pointer">+ ADD TYPE</button>`;
      }
      html += `<button id="ls-rearm-gun" style="background:#001a00;border:1px solid #83FF91;color:#83FF91;font-size:10px;padding:3px 8px;cursor:pointer">REARM 20MM (${CONTROLS.unlimitedGunAmmo ? 'INF' : gunAmmoRemaining})</button>`;
      html += `<button id="ls-clean" style="background:#1c1200;border:1px solid #ffcc44;color:#ffcc44;font-size:10px;padding:3px 10px;cursor:pointer;margin-left:auto">MISSILE FREE (CLEAN)</button>`;
      html += `</div>`;

      html += `<div style="display:flex;gap:8px;margin-top:8px">`;
      html += `<button id="ls-confirm" style="background:#003300;border:1px solid #33ff66;color:#33ff66;font-size:12px;padding:5px 16px;cursor:pointer;letter-spacing:1px;flex:1">CONFIRM</button>`;
      html += `<button id="ls-close" style="background:#001a00;border:1px solid #555;color:#aaa;font-size:12px;padding:5px 14px;cursor:pointer">X</button>`;
      html += `</div>`;
      html += `<div id="ls-err" style="color:#ff4444;font-size:10px;margin-top:6px;display:none"></div>`;

      armPanel.innerHTML = html;

      draftLoadout.forEach((_, si) => {
        const cntEl = document.getElementById(`ls-cnt-${si}`);
        const nameEl = document.getElementById(`ls-name-${si}`);
        if (cntEl) {
          cntEl.addEventListener('input', () => {
            syncDraftFromDom();
            const hdr = document.getElementById('ls-header');
            if (hdr) hdr.textContent = `[LOADOUT] ${totalMissiles(draftLoadout)}/${maxM} | MAX ${maxT} TYPES`;
          });
        }
        if (nameEl) {
          nameEl.addEventListener('change', () => syncDraftFromDom());
        }
        document.getElementById(`ls-del-${si}`).addEventListener('click', () => {
          syncDraftFromDom();
          draftLoadout.splice(si, 1);
          renderArmPanel();
        });
      });

      const addBtn = document.getElementById('ls-add');
      if (addBtn) addBtn.addEventListener('click', () => {
        syncDraftFromDom();
        if (draftLoadout.length < maxT) {
          const taken = draftLoadout.map(s => s.name);
          const next  = MISSILE_DEFS.find(m => !taken.includes(m.name));
          if (next) {
            draftLoadout.push({ ...next, count: 0 });
            renderArmPanel();
          }
        }
      });

      const rearmGunBtn = document.getElementById('ls-rearm-gun');
      if (rearmGunBtn) {
        rearmGunBtn.addEventListener('click', () => {
          rearmGunAmmo(false);
          rearmGunBtn.textContent = `REARM 20MM (${CONTROLS.unlimitedGunAmmo ? 'INF' : gunAmmoRemaining})`;
        });
      }

      document.getElementById('ls-clean').addEventListener('click', applyCleanMissileFree);

      document.getElementById('ls-confirm').addEventListener('click', () => {
        syncDraftFromDom();
        const err = document.getElementById('ls-err');
        const newLoadout = [];
        let total = 0, valid = true;

        draftLoadout.forEach(slot => {
          const def = MISSILE_DEFS.find(m => m.name === slot.name);
          const count = Math.max(0, parseInt(slot.count, 10) || 0);
          if (def) {
            newLoadout.push({ ...def, count });
            total += count;
          }
        });

        const types = newLoadout.filter(s => s.count > 0).length;
        if (total > maxM)      { err.textContent = `MAX ${maxM} MISSILES`; err.style.display = 'block'; valid = false; }
        else if (types > maxT) { err.textContent = `MAX ${maxT} TYPES`;    err.style.display = 'block'; valid = false; }

        if (valid) {
          if (total === 0) {
            applyCleanMissileFree();
            return;
          }
          loadout = newLoadout.filter(s => s.count > 0);
          activeSlotIdx = 0;
          activeMissile = loadout[0] || null;
          rebuildHardpointModels();
          if (document.activeElement && armPanel.contains(document.activeElement)) {
            document.activeElement.blur();
          }
          armPanel.style.display = 'none';
          showNotif('LOADOUT CONFIRMED', '#6bff85');
        }
      });

      document.getElementById('ls-close').addEventListener('click', () => {
        if (document.activeElement && armPanel.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        armPanel.style.display = 'none';
      });
    }

    function buildArmPanel() {
      draftLoadout = loadout.map(s => ({ ...s }));
      if (draftLoadout.length === 0) {
        const defaultDef = MISSILE_DEFS.find(m => m.name === 'AIM-120') || MISSILE_DEFS[0];
        if (defaultDef) draftLoadout.push({ ...defaultDef, count: 0 });
      }
      renderArmPanel();
    }

    function positionArmPanel() {
      armPanel.style.top = '115px';
      armPanel.style.right = '16px';
      armPanel.style.left = 'auto';
      armPanel.style.transform = 'none';
    }

    function toggleLoadoutPanel() {
      if (!getHPConfig()) {
        showNotif('LOADOUT NOT AVAILABLE ON THIS AIRCRAFT', '#ffcc44');
        return;
      }
      if (armPanel.style.display === 'none') {
        buildArmPanel();
        positionArmPanel();
        armPanel.style.display = 'block';
      } else {
        if (document.activeElement && armPanel.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        armPanel.style.display = 'none';
      }
    }

    // -- UI: Target Destroyed ----------------------------------------------
    function showTargetDestroyed(msg) {
      const banner = document.createElement('div');
      Object.assign(banner.style, {
        position: 'fixed', bottom: '192px', left: '50%',
        transform: 'translateX(-50%)', color: '#6bff85',
        fontFamily: '"Consolas", "Lucida Console", monospace',
        fontSize: '13px', fontWeight: 'bold',
        letterSpacing: '2px', textTransform: 'uppercase',
        textShadow: '0 0 8px rgba(107,255,133,0.65), 0 1px 2px #000',
        zIndex: '35', pointerEvents: 'none',
        opacity: '1', transition: 'opacity 0.6s ease', whiteSpace: 'nowrap',
      });
      banner.textContent = msg || 'SPLASH ONE - TARGET DESTROYED';
      document.body.appendChild(banner);
      setTimeout(() => { banner.style.opacity = '0'; }, 2000);
      setTimeout(() => { banner.remove(); }, 2700);
    }

    // -- Lock helpers ------------------------------------------------------
    let lockedViaRadar = false;
    function emitLockStatus(locked) {
      if (locked && lockedPlayer) {
        const curMsl = activeMissile || getNextMissile();
        const seeker = lockedViaRadar ? 'ARH' : ((curMsl && curMsl.seeker) || 'ARH');
        if (seeker === 'IR' && !lockedViaRadar) return; // IR lock is passive (no RWR spike on target)
        const tMeta = getTargetNetMeta(lockedPlayer);
        const me = getOwnPilotMeta();
        lastRadarLockEmitTs = Date.now();
        emitCombatEvent({
          type: 'radar_lock',
          shooterId: myPilotId,
          shooterCallsign: me.callsign,
          shooterLLA: me.lla,
          targetId: tMeta.targetId,
          targetUid: tMeta.targetUid,
          targetCallsign: tMeta.targetCallsign,
          targetLLA: tMeta.targetLLA,
          seeker,
          fox: (curMsl && curMsl.fox) || 3,
        });
      } else {
        emitCombatEvent({
          type: 'radar_unlock',
          shooterId: myPilotId,
          shooterCallsign: getOwnPilotMeta().callsign,
        });
      }
    }

    function lockOn(player, viaRadar = false) {
      const changed = !lockedPlayer || lockedPlayer.id !== player.id || lockedViaRadar !== viaRadar;
      lockedPlayer = player;
      lockedViaRadar = viaRadar;
      lastLockDistM = null;
      lastLockSampleTs = 0;
      smoothedClosureKt = 0;
      updateIrGrowl();
      if (changed) emitLockStatus(true);
    }

    function unlock() {
      const hadLock = Boolean(lockedPlayer);
      lockedPlayer = null;
      lockedViaRadar = false;
      lastLockDistM = null;
      lastLockSampleTs = 0;
      smoothedClosureKt = 0;
      updateIrGrowl();
      if (hadLock) emitLockStatus(false);
    }

    const NOTIF_STORAGE_PREFIX = 'geofs_mxwl_seen_';
    let activeNotifEl = null;

    function hasSeenSessionNotif(key) {
      try {
        return Boolean(key && window.sessionStorage && sessionStorage.getItem(NOTIF_STORAGE_PREFIX + key) === '1');
      } catch (e) { return false; }
    }

    function markSessionNotifSeen(key) {
      try {
        if (key && window.sessionStorage) sessionStorage.setItem(NOTIF_STORAGE_PREFIX + key, '1');
      } catch (e) {}
    }

    // If onceKey is provided, the notification shows once per browser game session and is saved until the game is opened anew
    function showNotif(text, color, onceKey) {
      if (onceKey) {
        if (hasSeenSessionNotif(onceKey)) return;
        markSessionNotifSeen(onceKey);
      }
      if (activeNotifEl) {
        try { activeNotifEl.remove(); } catch (e) {}
        activeNotifEl = null;
      }
      const n = document.createElement('div');
      Object.assign(n.style, {
        position: 'fixed', bottom: '158px', left: '50%',
        transform: 'translateX(-50%)',
        background: 'rgba(0, 12, 4, 0.78)', color: color || '#6bff85',
        fontFamily: '"Consolas", "Lucida Console", monospace', fontSize: '11px',
        padding: '4px 14px', borderRadius: '2px',
        border: `1px solid ${color || '#6bff85'}`,
        zIndex: '35', pointerEvents: 'none', transition: 'opacity 0.5s',
        letterSpacing: '1px', whiteSpace: 'nowrap',
      });
      n.textContent = text;
      document.body.appendChild(n);
      activeNotifEl = n;
      setTimeout(() => { n.style.opacity = '0'; }, 2000);
      setTimeout(() => {
        if (activeNotifEl === n) activeNotifEl = null;
        n.remove();
      }, 2600);
    }

    // -- Fire sequence -----------------------------------------------------
    function fireSequence() {
      if (!lockedPlayer) { showNotif('NO LOCK - PLACE TARGET IN SEEKER CIRCLE', '#ffbb33', 'no_lock'); return; }
      const now    = Date.now();
      const cdLeft = Math.ceil((lastFireTime + FIRE_COOLDOWN - now) / 1000);
      if (cdLeft > 0) { showNotif(`RELOAD ${cdLeft}S`, '#ffbb33', 'reload_wait'); return; }

      const missile = getNextMissile();
      if (!missile) { showNotif('WINCHESTER - NO MISSILES', '#ff5555', 'winchester'); return; }

      activeMissile = missile;
      const target  = lockedPlayer;
      lastFireTime  = now;

      playLaunchSound();
      consumeMissile();
      const foxCode = missile.fox || (missile.counter === 'flares' ? 2 : 3);
      showNotif(`FOX ${foxCode} - ${missile.name}`, '#33ff66', 'fox_fire');

      const myLLA = [...geofs.aircraft.instance.llaLocation];
      fireMissileSmoke(
        myLLA,
        target,
        missile,
        (lastTargetLLA) => {
          const live = getLivePosition(target.id) || lastTargetLLA;
          spawnExplosion(
            live ? live.lat       : myLLA[0],
            live ? live.lon       : myLLA[1],
            live ? live.altMeters : myLLA[2]
          );
          showTargetDestroyed();
          speakBetty('Splash one', 3000);
          activeMissile = getNextMissile();
          unlock();
        },
        (missReason) => {
          showNotif(`${missile.name}: ${missReason || 'MISSED'}`, '#ff8844', 'missile_miss');
          activeMissile = getNextMissile();
        }
      );
    }

    let leftDownState = null;
    let gunsKeyHeld   = false;
    let gunsMouseHeld = false;

    // -- Toggle arm (Master Switch) ----------------------------------------
    let lastHudCamMode = null;
    function toggleArm() {
      armed = !armed;
      if (armed) {
        activeMissile = (loadout[activeSlotIdx] && loadout[activeSlotIdx].count > 0)
          ? loadout[activeSlotIdx]
          : getNextMissile();
        lastHudCamMode = window.geofs && geofs.camera ? geofs.camera.currentMode : null;
        dcsHudCanvas.style.display = 'block';
        suppressGeofsBuiltinHud(true);
        setTimeout(() => { if (armed) suppressGeofsBuiltinHud(true); }, 250);
        unlock();
        startScan();
        updateIrGrowl();
        const modeTxt = weaponMode === 'dogfight' ? 'DGFT' : weaponMode === 'gun' ? 'GUN' : (activeMissile ? activeMissile.name : 'NO MSL');
        showNotif(`MASTER ARM ON - ${modeTxt}`, '#83FF91', 'master_arm');
      } else {
        dcsHudCanvas.style.display = 'none';
        hctx.clearRect(0, 0, dcsHudCanvas.width, dcsHudCanvas.height);
        suppressGeofsBuiltinHud(false);
        stopScan();
        stopIrGrowl();
        unlock();
        if (CONTROLS.requireArmForGuns && (gunsKeyHeld || gunsMouseHeld)) {
          gunsKeyHeld = false;
          gunsMouseHeld = false;
          if (typeof stopGuns === 'function') stopGuns();
        }
      }
    }

    window.addEventListener('beforeunload', () => {
      if (armed) suppressGeofsBuiltinHud(false);
    });

    // -- Scan & DCS HUD loop -----------------------------------------------
    let hudSuppressCheckTick = 0;
    function startScan() {
      if (scanRAF) return;
      const tick = (nowMs) => {
        if (!armed) { scanRAF = null; return; }
        hudSuppressCheckTick++;
        const curCamMode = window.geofs && geofs.camera ? geofs.camera.currentMode : null;
        if (curCamMode !== lastHudCamMode || hudSuppressCheckTick % 30 === 0) {
          lastHudCamMode = curCamMode;
          suppressGeofsBuiltinHud(true);
        }

        const sp = getNoseScreenPos();
        if (sp) nosePos = sp;

        const p = findTargetInAcqVolume(sp || nosePos);
        if (p && !lockedPlayer) { lockOn(p); }
        if (lockedPlayer) {
          const myLLA = geofs.aircraft.instance.llaLocation;
          const lla   = getLivePosition(lockedPlayer.id) || getPlayerLLA(lockedPlayer.marker, lockedPlayer.id);
          const outOfRange = !lla || haversineM(myLLA[0], myLLA[1], lla.lat, lla.lon) > RANGE_M;
          const curMslLock = activeMissile || getNextMissile();
          const maxGimbal = (weaponMode === 'missile' && curMslLock && curMslLock.seeker === 'IR' && curMslLock.offBoresightDeg)
            ? Math.max(RADAR_GIMBAL_DEG, curMslLock.offBoresightDeg)
            : RADAR_GIMBAL_DEG;
          // Independent of camera head angle: keep lock unless target goes out of range or beyond seeker/radar gimbal
          const offGimbal = !lockedViaRadar && lla && getTargetNoseAngleDeg(lla) > maxGimbal;
          if (outOfRange || offGimbal) {
            unlock();
          } else if (Date.now() - lastRadarLockEmitTs >= 3200) {
            emitLockStatus(true);
          }
        }

        updateIrGrowl();
        renderDcsHud(nowMs);
        scanRAF = requestAnimationFrame(tick);
      };
      scanRAF = requestAnimationFrame(tick);
    }

    function stopScan() {
      if (scanRAF) { cancelAnimationFrame(scanRAF); scanRAF = null; }
      stopIrGrowl();
    }

    // -- Countermeasure Flares (Middle Mouse by default) -------------------
    let lastFlareTime = 0;
    const FLARE_COOLDOWN = 900;

    function playFlarePopSound() {
      try {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const dur = 0.14;
        const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.35));
        }
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 650;
        const gain = audioCtx.createGain();
        gain.gain.value = 0.28;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(audioCtx.destination);
        src.start();
      } catch (e) {}
    }

    function deployFlares(silentNotif) {
      const now = Date.now();
      if (now - lastFlareTime < FLARE_COOLDOWN) return false;
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation || !ac.object3d || !ac.object3d.worldRotation) return false;
      const lla = ac.llaLocation;
      const wr  = ac.object3d.worldRotation;
      if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[0] || !wr[1] || !wr[2]) return false;
      const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
      if (!isFiniteVec3(origin)) return false;
      lastFlareTime = now;
      lastFlareSpoofTs = now;

      const enu = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
      const rE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[0][0], wr[0][1], wr[0][2]), new Cesium.Cartesian3()),
        1, 0, 0
      );
      const fE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]), new Cesium.Cartesian3()),
        0, 1, 0
      );
      const uE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[2][0], wr[2][1], wr[2][2]), new Cesium.Cartesian3()),
        0, 0, 1
      );

      const viewer = geofs.api.viewer;
      const ejectDirs = [-1, 1];
      ejectDirs.forEach((side, idx) => {
        setTimeout(() => {
          playFlarePopSound();
          const startPos = new Cesium.Cartesian3(
            origin.x - fE.x * 3 + rE.x * side * 1.4 - uE.x * 0.6,
            origin.y - fE.y * 3 + rE.y * side * 1.4 - uE.y * 0.6,
            origin.z - fE.z * 3 + rE.z * side * 1.4 - uE.z * 0.6
          );
          if (!isFiniteVec3(startPos)) return;
          const cur = startPos.clone();
          const vel = new Cesium.Cartesian3(
            (rE.x * side * 26 - fE.x * 18 - uE.x * 10),
            (rE.y * side * 26 - fE.y * 18 - uE.y * 10),
            (rE.z * side * 26 - fE.z * 18 - uE.z * 10)
          );
          const startCarto = Cesium.Cartographic.fromCartesian(cur);
          if (!startCarto) return;
          const sLat = Cesium.Math.toDegrees(startCarto.latitude);
          const sLon = Cesium.Math.toDegrees(startCarto.longitude);
          const sAlt = startCarto.height;
          if (!isValidLLA(sLat, sLon, sAlt)) return;

          const anchor = { lla: [sLat, sLon, sAlt, 0, 0, 0] };
          let emitter = null;
          try {
            if (geofs.fx && geofs.fx.ParticleEmitter && multiplayer.contrailEmitters && multiplayer.contrailEmitters[1]) {
              emitter = new geofs.fx.ParticleEmitter(Object.assign({},
                multiplayer.contrailEmitters[1], {
                  anchor, duration: 2500, rate: 0.05, life: 1600,
                  size: [3, 9], startOpacity: 0.85, endOpacity: 0.0,
                }
              ));
            }
          } catch (e) { emitter = null; }

          let flareEntity = null;
          try {
            flareEntity = viewer.entities.add({
              position: new Cesium.CallbackProperty(() => cur, false),
              point: {
                pixelSize: 10,
                color: Cesium.Color.fromCssColorString('#ffe680'),
                outlineColor: Cesium.Color.fromCssColorString('#ff8800'),
                outlineWidth: 3,
                disableDepthTestDistance: 0,
              },
            });
          } catch (e) { flareEntity = null; }

          const born = performance.now();
          let lastT = born;
          const timer = setInterval(() => {
            const tNow = performance.now();
            const dt = Math.max(0, Math.min((tNow - lastT) / 1000, 0.05));
            lastT = tNow;
            const age = (tNow - born) / 1000;
            if (age > 2.4) {
              clearInterval(timer);
              if (flareEntity) {
                try {
                  if (viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) {
                    viewer.entities.remove(flareEntity);
                  }
                } catch (e) {}
              }
              if (emitter) {
                try { emitter.rate = 0; } catch (e) {}
                setTimeout(() => { try { emitter.destroy(); } catch (e) {} }, 1800);
              }
              return;
            }
            // Gravity + air drag
            const mag = Math.sqrt(cur.x * cur.x + cur.y * cur.y + cur.z * cur.z) || 1;
            const vx = vel.x * 0.965 - (cur.x / mag) * 9.8 * dt;
            const vy = vel.y * 0.965 - (cur.y / mag) * 9.8 * dt;
            const vz = vel.z * 0.965 - (cur.z / mag) * 9.8 * dt;
            const nx = cur.x + vx * dt;
            const ny = cur.y + vy * dt;
            const nz = cur.z + vz * dt;
            if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) return;
            vel.x = vx; vel.y = vy; vel.z = vz;
            cur.x = nx; cur.y = ny; cur.z = nz;
            const c = Cesium.Cartographic.fromCartesian(cur);
            if (c) {
              const latD = Cesium.Math.toDegrees(c.latitude);
              const lonD = Cesium.Math.toDegrees(c.longitude);
              if (isValidLLA(latD, lonD, c.height)) {
                anchor.lla[0] = latD;
                anchor.lla[1] = lonD;
                anchor.lla[2] = c.height;
              }
            }
          }, 30);
        }, idx * 90);
      });
      if (!silentNotif) {
        const me = getOwnPilotMeta();
        emitCombatEvent({ type: 'cms_deploy', kind: 'flares', lla: me.lla });
        showNotif('FLARES DEPLOYED', '#ffcc44', 'flares');
      }
      return true;
    }

    let lastChaffTime = 0;
    const CHAFF_COOLDOWN = 900;

    function playChaffPopSound() {
      try {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const dur = 0.09;
        const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.28));
        }
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = 1850;
        const gain = audioCtx.createGain();
        gain.gain.value = 0.22;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(audioCtx.destination);
        src.start();
      } catch (e) {}
    }

    function deployChaff(silentNotif) {
      const now = Date.now();
      if (now - lastChaffTime < CHAFF_COOLDOWN) return false;
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation || !ac.object3d || !ac.object3d.worldRotation) return false;
      const lla = ac.llaLocation;
      const wr  = ac.object3d.worldRotation;
      if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[0] || !wr[1] || !wr[2]) return false;
      const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
      if (!isFiniteVec3(origin)) return false;
      lastChaffTime = now;
      lastChaffSpoofTs = now;

      const enu = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
      const rE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[0][0], wr[0][1], wr[0][2]), new Cesium.Cartesian3()),
        1, 0, 0
      );
      const fE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]), new Cesium.Cartesian3()),
        0, 1, 0
      );
      const uE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[2][0], wr[2][1], wr[2][2]), new Cesium.Cartesian3()),
        0, 0, 1
      );

      const viewer = geofs.api.viewer;
      [-1, 1].forEach((side, idx) => {
        setTimeout(() => {
          playChaffPopSound();
          const startPos = new Cesium.Cartesian3(
            origin.x - fE.x * 4.5 + rE.x * side * 1.8 + uE.x * 0.4,
            origin.y - fE.y * 4.5 + rE.y * side * 1.8 + uE.y * 0.4,
            origin.z - fE.z * 4.5 + rE.z * side * 1.8 + uE.z * 0.4
          );
          if (!isFiniteVec3(startPos)) return;
          const cur = startPos.clone();
          const vel = new Cesium.Cartesian3(
            rE.x * side * 18 - fE.x * 24 + uE.x * 5,
            rE.y * side * 18 - fE.y * 24 + uE.y * 5,
            rE.z * side * 18 - fE.z * 24 + uE.z * 5
          );
          let chaffEntity = null;
          try {
            chaffEntity = viewer.entities.add({
              position: new Cesium.CallbackProperty(() => cur, false),
              point: {
                pixelSize: 11,
                color: Cesium.Color.fromCssColorString('#d8ecff'),
                outlineColor: Cesium.Color.fromCssColorString('#66aaff'),
                outlineWidth: 2,
                disableDepthTestDistance: 0,
              },
            });
          } catch (e) { chaffEntity = null; }

          const born = performance.now();
          let lastT = born;
          const timer = setInterval(() => {
            const tNow = performance.now();
            const dt = Math.max(0, Math.min((tNow - lastT) / 1000, 0.05));
            lastT = tNow;
            if ((tNow - born) / 1000 > 2.2) {
              clearInterval(timer);
              if (chaffEntity) {
                try {
                  if (viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) {
                    viewer.entities.remove(chaffEntity);
                  }
                } catch (e) {}
              }
              return;
            }
            const mag = Math.sqrt(cur.x * cur.x + cur.y * cur.y + cur.z * cur.z) || 1;
            const vx = vel.x * 0.94 - (cur.x / mag) * 2.2 * dt;
            const vy = vel.y * 0.94 - (cur.y / mag) * 2.2 * dt;
            const vz = vel.z * 0.94 - (cur.z / mag) * 2.2 * dt;
            const nx = cur.x + vx * dt;
            const ny = cur.y + vy * dt;
            const nz = cur.z + vz * dt;
            if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) return;
            vel.x = vx; vel.y = vy; vel.z = vz;
            cur.x = nx; cur.y = ny; cur.z = nz;
          }, 35);
        }, idx * 75);
      });
      if (!silentNotif) {
        const me = getOwnPilotMeta();
        emitCombatEvent({ type: 'cms_deploy', kind: 'chaff', lla: me.lla });
        showNotif('CHAFF DEPLOYED', '#99ddff', 'chaff');
      }
      return true;
    }

    function deployCountermeasures(forcedMode) {
      const mode = forcedMode || CMS_MODES[cmsModeIdx];
      const me = getOwnPilotMeta();
      if (mode === 'F+C') {
        const fOk = deployFlares(true);
        const cOk = deployChaff(true);
        if (fOk || cOk) {
          emitCombatEvent({ type: 'cms_deploy', kind: 'both', lla: me.lla });
          showNotif('CMS: FLARES + CHAFF', '#ffcc44', 'cms_fc');
        }
      } else if (mode === 'FLR') {
        deployFlares(false);
      } else if (mode === 'CHF') {
        deployChaff(false);
      }
    }

    // -- Input helpers & Key/Mouse bindings (configured via CONTROLS above) --
    function matchKey(eventKey, configuredKey) {
      if (!configuredKey || !eventKey) return false;
      return eventKey.toLowerCase() === String(configuredKey).toLowerCase();
    }

    function fmtKey(k) {
      if (!k) return 'OFF';
      return k.length === 1 ? k.toUpperCase() : k.toUpperCase();
    }

    function fmtMouse(btn) {
      if (btn === 0) return 'LMB';
      if (btn === 1) return 'MMB';
      if (btn === 2) return 'RMB';
      return btn == null ? 'OFF' : `M${btn}`;
    }

    function buildControlsHint(hudActive) {
      const armLbl = hudActive ? 'DISARM' : 'ARM';
      const gunBind = CONTROLS.fireGunKey ? fmtKey(CONTROLS.fireGunKey) : fmtMouse(CONTROLS.fireGunsMouse);
      const mslBind = CONTROLS.fireMissileKey ? fmtKey(CONTROLS.fireMissileKey) : fmtMouse(CONTROLS.fireMissileMouse);
      const cmsBind = CONTROLS.deployFlaresKey ? fmtKey(CONTROLS.deployFlaresKey) : fmtMouse(CONTROLS.deployFlaresMouse);
      const cycK = fmtKey(CONTROLS.cycleWeaponKey);
      const modeLbl = weaponMode === 'dogfight' ? 'DGFT' : weaponMode === 'gun' ? 'GUN' : 'MSL';
      return `[${fmtKey(CONTROLS.armToggleKey)}] ${armLbl}  ` +
             `[${gunBind}] GUN  ` +
             `[${mslBind}] MSL  ` +
             `[${cycK}] CYC  ` +
             `[S+${cycK}] ${modeLbl}  ` +
             `[S+E] ${acmMode}  ` +
             `[S+H] HUD  ` +
             `[S+B] BRT  ` +
             `[S+C] CHF  ` +
             `[${cmsBind}] ${CMS_MODES[cmsModeIdx]}  ` +
             `[${fmtKey(CONTROLS.loadoutToggleKey)}] LOAD  ` +
             `[${fmtKey(CONTROLS.rwrToggleKey)}] THREAT`;
    }

    function isUiTarget(target) {
      if (!target || !target.closest) return false;
      if (radarContainer.contains(target) || armPanel.contains(target) || (typeof rwrContainer !== 'undefined' && rwrContainer.contains(target))) {
        return true;
      }
      return Boolean(target.closest(
        'button, input, select, textarea, a, [role="button"], ' +
        '.geofs-ui-left, .geofs-ui-right, .geofs-ui-bottom, .geofs-ui-top, ' +
        '.geofs-list, .geofs-preference-list, .geofs-toggle-panel, ' +
        '.geofs-map-viewport, .geofs-map-container, .geofs-map-list, .geofs-nav, ' +
        '.leaflet-container, .leaflet-control'
      ));
    }

    let radarContainerHidden = false;
    function toggleRadarFullVisibility() {
      radarContainerHidden = !radarContainerHidden;
      radarContainer.style.display = radarContainerHidden ? 'none' : 'block';
    }

    let rwrContainerHidden = false;
    function toggleRwrVisibility() {
      rwrContainerHidden = !rwrContainerHidden;
      if (typeof rwrContainer !== 'undefined') {
        rwrContainer.style.display = rwrContainerHidden ? 'none' : 'block';
      }
    }

    function isTypingTarget() {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
    }

    let audioWarmDone = false;
    function warmAudioEngines() {
      try {
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
        if (!audioWarmDone && 'speechSynthesis' in window) {
          audioWarmDone = true;
          window.speechSynthesis.getVoices();
        }
      } catch (e) {}
    }

    // Keyboard controls (capture phase so W/D fire reliably without affecting GeoFS camera/mouse)
    window.addEventListener('keydown', e => {
      warmAudioEngines();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget()) return;

      if (e.key === 'Escape' && armPanel.style.display === 'block') {
        e.preventDefault();
        e.stopPropagation();
        toggleLoadoutPanel();
        return;
      }

      if (matchKey(e.key, CONTROLS.fireGunKey) && (!CONTROLS.requireArmForGuns || armed)) {
        e.preventDefault();
        e.stopPropagation();
        if (!gunsKeyHeld) {
          gunsKeyHeld = true;
          startGuns();
        }
        return;
      }

      if (matchKey(e.key, CONTROLS.fireMissileKey) && armed) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) fireSequence();
        return;
      }

      if (e.shiftKey && (matchKey(e.key, CONTROLS.hudThemeKey) || e.code === 'KeyH')) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) cycleHudTheme();
        return;
      }

      if (e.shiftKey && (matchKey(e.key, CONTROLS.hudBrightnessKey) || e.code === 'KeyB')) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) cycleHudBrightness();
        return;
      }

      if (e.shiftKey && (matchKey(e.key, CONTROLS.acmModeKey) || e.code === 'KeyE')) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) toggleAcmMode();
        return;
      }

      if (e.shiftKey && (matchKey(e.key, CONTROLS.deployChaffKey) || e.code === 'KeyC')) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) deployChaff(false);
        return;
      }

      if (matchKey(e.key, CONTROLS.deployFlaresKey)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) deployCountermeasures();
        return;
      }

      if (matchKey(e.key, CONTROLS.armToggleKey))              { e.preventDefault(); e.stopPropagation(); if (!e.repeat) toggleArm(); }
      if (matchKey(e.key, CONTROLS.cycleWeaponKey) || (CONTROLS.cycleWeaponKey === 'q' && e.code === 'KeyQ')) {
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) toggleWeaponMode();
          return;
        } else if (armed) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) cycleSlot(1);
        }
      }
      if (matchKey(e.key, CONTROLS.unlockKey) && armed)        { e.preventDefault(); e.stopPropagation(); if (!e.repeat) unlock(); }
      if (matchKey(e.key, CONTROLS.loadoutToggleKey))          { e.preventDefault(); e.stopPropagation(); if (!e.repeat) toggleLoadoutPanel(); }
      if (matchKey(e.key, CONTROLS.radarHideAllKey))           { e.preventDefault(); e.stopPropagation(); if (!e.repeat) toggleRadarFullVisibility(); }
      if (matchKey(e.key, CONTROLS.rwrToggleKey) || (CONTROLS.rwrToggleKey === '\\' && e.code === 'Backslash' && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) toggleRwrVisibility();
      }
      if (matchKey(e.key, CONTROLS.radarToggleKey)) {
        e.stopPropagation();
        if (e.repeat) return;
        radarVis = !radarVis;
        radarCanvas.style.display  = radarVis ? 'block' : 'none';
        radarFooter.style.display  = radarVis ? 'flex'  : 'none';
        document.getElementById('rdr-tog-btn').textContent = radarVis ? 'HID' : 'SHW';
      }
    }, true);

    window.addEventListener('keyup', e => {
      if (matchKey(e.key, CONTROLS.fireGunKey) && gunsKeyHeld) {
        e.preventDefault();
        e.stopPropagation();
        gunsKeyHeld = false;
        if (!gunsMouseHeld) stopGuns();
      }
    }, true);

    // Optional mouse controls (disabled when CONTROLS mouse fields are null so GeoFS mouse/camera stays 100% free)
    window.addEventListener('mousedown', e => {
      if (CONTROLS.fireMissileMouse == null && CONTROLS.fireGunsMouse == null && CONTROLS.deployFlaresMouse == null) return;
      if (isUiTarget(e.target)) return;

      if (CONTROLS.fireMissileMouse != null && e.button === CONTROLS.fireMissileMouse) {
        leftDownState = { x: e.clientX, y: e.clientY };
      }

      if (CONTROLS.fireGunsMouse != null && e.button === CONTROLS.fireGunsMouse) {
        if (!CONTROLS.requireArmForGuns || armed) {
          e.preventDefault();
          gunsMouseHeld = true;
          startGuns();
        }
      }

      if (CONTROLS.deployFlaresMouse != null && e.button === CONTROLS.deployFlaresMouse) {
        e.preventDefault();
        deployCountermeasures();
      }
    }, true);

    window.addEventListener('mouseup', e => {
      if (CONTROLS.fireMissileMouse == null && CONTROLS.fireGunsMouse == null) return;

      if (CONTROLS.fireMissileMouse != null && e.button === CONTROLS.fireMissileMouse && leftDownState) {
        const dist = Math.hypot(e.clientX - leftDownState.x, e.clientY - leftDownState.y);
        leftDownState = null;
        if (armed && !isUiTarget(e.target) && dist <= CONTROLS.dragThresholdPx) {
          fireSequence();
        }
      }

      if (CONTROLS.fireGunsMouse != null && e.button === CONTROLS.fireGunsMouse && gunsMouseHeld) {
        gunsMouseHeld = false;
        if (!gunsKeyHeld) stopGuns();
      }
    }, true);

    window.addEventListener('blur', () => {
      leftDownState = null;
      if (gunsKeyHeld || gunsMouseHeld) {
        gunsKeyHeld = false;
        gunsMouseHeld = false;
        stopGuns();
      }
    });

    window.addEventListener('contextmenu', e => {
      if (CONTROLS.fireGunsMouse === 2 && !isUiTarget(e.target) && (!CONTROLS.requireArmForGuns || armed || gunsMouseHeld)) {
        e.preventDefault();
      }
    }, true);

    showNotif(`GeoFS Military Addon v10.0 DCS Multiplayer - ${buildControlsHint(false)}`, '#6bff85', 'startup_hint');

    // -- GUN SYSTEM (20mm ballistic tracers + M61 sound + 3D air-to-air hits) -
    const GUN_RATE     = 45;
    const GUN_RANGE    = 1100;
    const GUN_FLOOR    = 3;
    const TRACER_SPEED = BULLET_MUZZLE_MPS;
    const TRACER_LEN   = 11;
    const GUN_HIT_RADIUS_M = 15.0;
    const GUN_KILL_HITS    = 5;
    let gunFiring      = false;
    let gunSmokeEmitter = null;
    let gunSmokeAnchor  = null;
    let gunSpawnAccum   = 0;
    let lastGunFrameTs  = performance.now();
    const activeTracers = [];

    function pointToSegmentDistSq(px, py, pz, ax, ay, az, bx, by, bz) {
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const lenSq = abx * abx + aby * aby + abz * abz;
      if (lenSq < 1e-6) return (px - ax) ** 2 + (py - ay) ** 2 + (pz - az) ** 2;
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq));
      const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t;
      return (px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2;
    }

    function spawnGunImpactSpark(worldPos) {
      try {
        const viewer = geofs.api.viewer;
        if (!viewer || (viewer.isDestroyed && viewer.isDestroyed())) return;
        const pos = worldPos.clone();
        const ent = viewer.entities.add({
          position: pos,
          point: {
            pixelSize: 13,
            color: Cesium.Color.fromCssColorString('#ffe070'),
            outlineColor: Cesium.Color.fromCssColorString('#ff6600'),
            outlineWidth: 3,
            disableDepthTestDistance: 0,
          },
        });
        setTimeout(() => {
          try {
            if (viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) viewer.entities.remove(ent);
          } catch (e) {}
        }, 160);
      } catch (e) {}
    }

    function getGunMuzzleAnchor() {
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation || !ac.object3d || !ac.object3d.worldRotation) return null;
      const lla = ac.llaLocation;
      const wr  = ac.object3d.worldRotation;
      if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[1]) return null;
      const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
      if (!isFiniteVec3(origin)) return null;
      const enu = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
      const fE  = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]), new Cesium.Cartesian3()),
        0, 1, 0
      );
      const muzzle = new Cesium.Cartesian3(
        origin.x + fE.x * 4,
        origin.y + fE.y * 4,
        origin.z + fE.z * 4
      );
      const carto = Cesium.Cartographic.fromCartesian(muzzle);
      if (!carto) return null;
      const mLat = Cesium.Math.toDegrees(carto.latitude);
      const mLon = Cesium.Math.toDegrees(carto.longitude);
      if (!isValidLLA(mLat, mLon, carto.height)) return null;
      return [mLat, mLon, carto.height];
    }

    function getTerrainHeightM(lat, lon) {
      try {
        if (typeof geofs.getGroundAltitude === 'function') {
          const res = geofs.getGroundAltitude(lat, lon);
          if (typeof res === 'number' && !isNaN(res)) return res;
          if (res && res.location && typeof res.location[2] === 'number') return res.location[2];
          if (res && typeof res.altitude === 'number') return res.altitude;
        }
      } catch (e) {}
      return 0;
    }

    const tracerCollection = new Cesium.PolylineCollection();
    geofs.api.viewer.scene.primitives.add(tracerCollection);

    function spawnTracer() {
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.object3d || !ac.object3d.worldRotation || !ac.llaLocation) return;
      const lla = ac.llaLocation;
      const wr  = ac.object3d.worldRotation;
      if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[1]) return;
      const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
      if (!isFiniteVec3(origin)) return;
      const enu    = Cesium.Transforms.eastNorthUpToFixedFrame(origin);
      const fE = safeNormalize(
        Cesium.Matrix4.multiplyByPointAsVector(enu,
          new Cesium.Cartesian3(wr[1][0], wr[1][1], wr[1][2]),
          new Cesium.Cartesian3()),
        0, 1, 0
      );

      const hX = origin.x + fE.x * 6;
      const hY = origin.y + fE.y * 6;
      const hZ = origin.z + fE.z * 6;
      if (!Number.isFinite(hX) || !Number.isFinite(hY) || !Number.isFinite(hZ)) return;

      const ownSpd = Math.max(0, ac.trueSpeed || ac.groundSpeed || 0);
      const vx = fE.x * (TRACER_SPEED + ownSpd);
      const vy = fE.y * (TRACER_SPEED + ownSpd);
      const vz = fE.z * (TRACER_SPEED + ownSpd);

      // Non-degenerate initial segment (0.5m) so Cesium PolylineCollection never receives 0-length tangents
      const line = tracerCollection.add({
        positions: [
          new Cesium.Cartesian3(hX - fE.x * 0.5, hY - fE.y * 0.5, hZ - fE.z * 0.5),
          new Cesium.Cartesian3(hX, hY, hZ),
        ],
        width: 2.2,
        material: Cesium.Material.fromType('PolylineGlow', {
          glowPower: 0.25,
          color: Cesium.Color.fromCssColorString('#ffaa55'),
        }),
      });

      activeTracers.push({
        hX, hY, hZ,
        vx, vy, vz,
        dirX: fE.x, dirY: fE.y, dirZ: fE.z,
        distTravelled: 0,
        line,
      });
    }

    geofs.api.addFrameCallback(function () {
      try {
        const now = performance.now();
        const dt  = Math.min(Math.max((now - lastGunFrameTs) / 1000, 0), 0.05);
        lastGunFrameTs = now;

        const acLoop = geofs.aircraft && geofs.aircraft.instance;
        if (acLoop && !acLoop.airborne && (acLoop.groundSpeed || 0) < 3 && gunAmmoRemaining < GUN_MAX_AMMO && !gunFiring) {
          rearmGunAmmo(true);
        }

        if (gunFiring) {
          if (!CONTROLS.unlimitedGunAmmo) {
            gunAmmoFloat = Math.max(0, gunAmmoFloat - GUN_ROUNDS_PER_SEC * dt);
            gunAmmoRemaining = Math.ceil(gunAmmoFloat);
            if (gunAmmoRemaining <= 120 && gunAmmoRemaining > 0 && !lowAmmoNotified) {
              lowAmmoNotified = true;
              showNotif(`LOW 20MM AMMO: ${gunAmmoRemaining} RDS`, '#ffd24d');
            }
            if (gunAmmoRemaining <= 0) {
              gunAmmoRemaining = 0;
              gunAmmoFloat = 0;
              stopGuns();
              showNotif('20MM AMMO EMPTY', '#ff5c5c');
            }
          }
          if (gunFiring) {
            if (gunSmokeAnchor) {
              try {
                const mLLA = getGunMuzzleAnchor();
                if (mLLA) {
                  gunSmokeAnchor.lla[0] = mLLA[0];
                  gunSmokeAnchor.lla[1] = mLLA[1];
                  gunSmokeAnchor.lla[2] = mLLA[2];
                }
              } catch (e) {}
            }
            gunSpawnAccum += dt;
            const spawnInterval = 1 / GUN_RATE;
            while (gunSpawnAccum >= spawnInterval) {
              gunSpawnAccum -= spawnInterval;
              spawnTracer();
            }
          }
        }

        if (activeTracers.length === 0) return;

        // Gather close-range airborne/surface targets once per frame for air-to-air tracer hits
        const nearbyTargets = [];
        const ac = geofs.aircraft && geofs.aircraft.instance;
        const myLLA = ac && ac.llaLocation;
        if (myLLA && isValidLLA(myLLA[0], myLLA[1], myLLA[2])) {
          getAllTargets().forEach(t => {
            if (haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon) <= 2800) {
              const tPos = Cesium.Cartesian3.fromDegrees(t.lla.lon, t.lla.lat, t.lla.altMeters);
              if (isFiniteVec3(tPos)) nearbyTargets.push({ id: t.id, callsign: t.callsign, lla: t.lla, pos: tPos });
            }
          });
        }

        const hitRadiusSq = GUN_HIT_RADIUS_M * GUN_HIT_RADIUS_M;

        for (let i = activeTracers.length - 1; i >= 0; i--) {
          const t = activeTracers[i];
          const prevX = t.hX, prevY = t.hY, prevZ = t.hZ;

          // Apply Earth gravity continuously along radial down vector
          const mag = Math.sqrt(t.hX * t.hX + t.hY * t.hY + t.hZ * t.hZ) || 1;
          t.vx -= (t.hX / mag) * 9.81 * dt;
          t.vy -= (t.hY / mag) * 9.81 * dt;
          t.vz -= (t.hZ / mag) * 9.81 * dt;

          t.hX += t.vx * dt;
          t.hY += t.vy * dt;
          t.hZ += t.vz * dt;
          const vMag = Math.hypot(t.vx, t.vy, t.vz) || 1;
          t.dirX = t.vx / vMag;
          t.dirY = t.vy / vMag;
          t.dirZ = t.vz / vMag;
          t.distTravelled += vMag * dt;

          if (!Number.isFinite(t.hX) || !Number.isFinite(t.hY) || !Number.isFinite(t.hZ)) {
            tracerCollection.remove(t.line);
            activeTracers.splice(i, 1);
            continue;
          }

          // Check tracer segment against close multiplayer aircraft
          let hitTarget = null;
          for (let ti = 0; ti < nearbyTargets.length; ti++) {
            const tgt = nearbyTargets[ti];
            const dSq = pointToSegmentDistSq(
              tgt.pos.x, tgt.pos.y, tgt.pos.z,
              prevX, prevY, prevZ,
              t.hX, t.hY, t.hZ
            );
            if (dSq <= hitRadiusSq) {
              hitTarget = tgt;
              break;
            }
          }

          if (hitTarget) {
            tracerCollection.remove(t.line);
            activeTracers.splice(i, 1);
            lastGunHitFlashTs = now;
            playGunHitSound();
            spawnGunImpactSpark(hitTarget.pos);

            const rec = gunTargetHits[hitTarget.id];
            if (!rec || now - rec.lastHitTs > 12000) {
              gunTargetHits[hitTarget.id] = { count: 1, lastHitTs: now };
            } else {
              rec.count++;
              rec.lastHitTs = now;
            }

            if (gunTargetHits[hitTarget.id].count >= GUN_KILL_HITS) {
              delete gunTargetHits[hitTarget.id];
              const gMeta = getTargetNetMeta(hitTarget);
              emitCombatEvent({
                type: 'gun_hit',
                shooterId: myPilotId,
                shooterCallsign: getOwnPilotMeta().callsign,
                targetId: gMeta.targetId,
                targetUid: gMeta.targetUid,
                targetCallsign: gMeta.targetCallsign,
                targetLLA: hitTarget.lla,
                isKill: true,
              });
              spawnExplosion(hitTarget.lla.lat, hitTarget.lla.lon, hitTarget.lla.altMeters);
              showTargetDestroyed(`GUN KILL - ${hitTarget.callsign}`);
              speakBetty('Splash one', 3000);
              if (lockedPlayer && lockedPlayer.id === hitTarget.id) unlock();
            } else if (gunTargetHits[hitTarget.id].count === 1 || gunTargetHits[hitTarget.id].count === 3) {
              const gMeta = getTargetNetMeta(hitTarget);
              emitCombatEvent({
                type: 'gun_hit',
                shooterId: myPilotId,
                shooterCallsign: getOwnPilotMeta().callsign,
                targetId: gMeta.targetId,
                targetUid: gMeta.targetUid,
                targetCallsign: gMeta.targetCallsign,
                targetLLA: hitTarget.lla,
                isKill: false,
              });
            }
            continue;
          }

          const carto = Cesium.Cartographic.fromCartesian(new Cesium.Cartesian3(t.hX, t.hY, t.hZ));
          if (!carto) {
            tracerCollection.remove(t.line);
            activeTracers.splice(i, 1);
            continue;
          }
          const latDeg = Cesium.Math.toDegrees(carto.latitude);
          const lonDeg = Cesium.Math.toDegrees(carto.longitude);
          const groundAlt = getTerrainHeightM(latDeg, lonDeg);

          if (carto.height < groundAlt + GUN_FLOOR || t.distTravelled > 3200) {
            tracerCollection.remove(t.line);
            activeTracers.splice(i, 1);
            continue;
          }

          t.line.positions = [
            new Cesium.Cartesian3(t.hX - t.dirX * TRACER_LEN, t.hY - t.dirY * TRACER_LEN, t.hZ - t.dirZ * TRACER_LEN),
            new Cesium.Cartesian3(t.hX, t.hY, t.hZ),
          ];
          const alpha = Math.max(0.2, 1 - t.distTravelled / 2500);
          if (t.line.material && t.line.material.uniforms && t.line.material.uniforms.color) {
            t.line.material.uniforms.color.alpha = alpha;
          }
        }
      } catch (e) {}
    });

    function startGuns() {
      if (gunFiring) return;
      if (!CONTROLS.unlimitedGunAmmo && gunAmmoRemaining <= 0) {
        showNotif('20MM AMMO EMPTY (LAND OR OPEN LOADOUT TO REARM)', '#ff5c5c');
        return;
      }
      gunFiring = true;
      gunSpawnAccum = 1 / GUN_RATE;
      startGunAudio();

      try {
        const mLLA = getGunMuzzleAnchor();
        if (mLLA && geofs.fx && geofs.fx.ParticleEmitter && multiplayer.contrailEmitters && multiplayer.contrailEmitters[1]) {
          gunSmokeAnchor = { lla: [...mLLA, 0, 0, 0] };
          gunSmokeEmitter = new geofs.fx.ParticleEmitter(Object.assign({},
            multiplayer.contrailEmitters[1], {
              anchor:       gunSmokeAnchor,
              duration:     60000,
              rate:         0.15,
              life:         400,
              size:         [1, 3],
              startOpacity: 0.7,
              endOpacity:   0.0,
            }
          ));
        }
      } catch (e) {
        gunSmokeAnchor = null;
      }
    }

    function stopGuns() {
      if (!gunFiring) return;
      gunFiring = false;
      gunSpawnAccum = 0;
      gunSmokeAnchor = null;
      stopGunAudio();
      if (gunSmokeEmitter) {
        const em = gunSmokeEmitter;
        gunSmokeEmitter = null;
        try { em.rate = 0; } catch (e) {}
        setTimeout(() => { try { em.destroy(); } catch (e) {} }, 1000);
      }
    }

    // -- RADAR - DCS F-16C FCR B-SCOPE (RWS / TWS / STT + BRAA + Click-Lock) --
    const RANGES_NM = [20, 40, 80, 160];
    let rangeIdx = 2; // default 80NM
    let radarVis = true;
    let radarScanMode = 'TWS'; // 'TWS' or 'RWS' (automatically indicates 'STT' when locked)
    let sweepX = 0;
    let sweepDir = 1;
    const SWEEP_SPEED = 2.6;
    const AZ_HALF = 60;
    const radarBlipPaint = {};
    const trackVelCache = {};
    let radarFrameCount = 0;
    let scanLineOffset = 0;
    let hiddenByGeofsOverlay = false;

    const radarContainer = document.createElement('div');
    Object.assign(radarContainer.style, {
      position: 'fixed', top: '38px', left: '14px', right: 'auto', bottom: 'auto',
      zIndex: '25', fontFamily: '"Consolas", "Lucida Console", monospace', userSelect: 'none',
      pointerEvents: 'auto',
      background: 'rgba(0, 10, 4, 0.92)',
      padding: '10px',
      border: '1px solid #1b4d24',
      boxShadow: '0 0 14px rgba(0, 255, 90, 0.08)',
    });
    document.body.appendChild(radarContainer);

    const radarHeader = document.createElement('div');
    Object.assign(radarHeader.style, {
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      color: '#6bff85', fontSize: '11px', letterSpacing: '1.2px',
      marginBottom: '6px', borderBottom: '1px solid #0e3818',
      paddingBottom: '5px', cursor: 'move',
    });
    radarHeader.innerHTML =
      `<span style="font-weight:bold;letter-spacing:0.8px">FCR</span>` +
      `<div style="display:flex;gap:3px;align-items:center">` +
      `<span id="rdr-range" style="color:#6bff85;font-size:9px;margin-right:1px">80NM</span>` +
      `<button id="rdr-mode-btn" title="Radar Scan Mode" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">TWS</button>` +
      `<button id="rdr-acm-btn" title="ACM / Gun Sub-Mode [Shift+E]" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">BOR</button>` +
      `<button id="rdr-hud-btn" title="HUD Contrast/Color [Shift+H]" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">DAY</button>` +
      `<button id="rdr-brt-btn" title="HUD Brightness [Shift+B]" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">100%</button>` +
      `<button id="rdr-cms-btn" title="Countermeasure Program [MMB]" style="background:#001f09;border:1px solid #2ab84d;color:#ffcc44;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">F+C</button>` +
      `<button id="rdr-rng-btn" title="Radar Range" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">RNG</button>` +
      `<button id="rdr-tog-btn" title="Hide/Show Scope" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 4px;cursor:pointer">HID</button>` +
      `</div>`;
    radarContainer.appendChild(radarHeader);

    const RW = 340, RH = 280;
    const BEZEL_H = 52;
    const CANVAS_W = RW, CANVAS_H = RH + BEZEL_H;

    const radarCanvas = document.createElement('canvas');
    radarCanvas.width = CANVAS_W; radarCanvas.height = CANVAS_H;
    radarCanvas.style.display = 'block';
    radarCanvas.style.cursor = 'crosshair';
    radarContainer.appendChild(radarCanvas);
    const rctx = radarCanvas.getContext('2d');

    const radarFooter = document.createElement('div');
    Object.assign(radarFooter.style, {
      display: 'flex', justifyContent: 'space-between',
      color: '#55dd72', fontSize: '10px', letterSpacing: '0.8px',
      marginTop: '5px', borderTop: '1px solid #0e3818', paddingTop: '4px',
    });
    radarFooter.innerHTML = `<span id="rdr-count">0 TRACKS</span><span id="rdr-mp" style="color:#ffcc44">MP INIT</span><span id="rdr-braa">NO BUG</span>`;
    radarContainer.appendChild(radarFooter);
    updateMpFooterBadge();

    function azToX(az) { return ((az + AZ_HALF) / (AZ_HALF * 2)) * RW; }
    function rangeToY(f) { return RH - f * RH; }

    function getContactAzRange(lla, myLLA) {
      const dLat = lla.lat - myLLA[0];
      const dLon = lla.lon - myLLA[1];
      const cosLat = Math.cos(myLLA[0] * Math.PI / 180);
      const northM = dLat * 111320;
      const eastM  = dLon * 111320 * cosLat;
      const hdgRad = ((geofs.aircraft.instance.htr && geofs.aircraft.instance.htr[0]) || 0) * Math.PI / 180;
      const fwd  =  northM * Math.cos(hdgRad) + eastM * Math.sin(hdgRad);
      const rgt  = -northM * Math.sin(hdgRad) + eastM * Math.cos(hdgRad);
      const distM = Math.sqrt(northM * northM + eastM * eastM);
      const azDeg = Math.atan2(rgt, Math.max(fwd, 1)) * 180 / Math.PI;
      return { az: azDeg, distM, fwd };
    }

    function updateBScopeBlips() {
      const myLLA = geofs.aircraft.instance.llaLocation;
      const rangeM = RANGES_NM[rangeIdx] * 1852;
      const now = performance.now();
      const myHdg = (geofs.aircraft.instance.htr && geofs.aircraft.instance.htr[0]) || 0;
      const targets = getAllTargets();
      const seen = new Set();

      targets.forEach(t => {
        const { id, callsign, marker, lla } = t;
        const { az, distM, fwd } = getContactAzRange(lla, myLLA);
        if (fwd < -500 || distM > rangeM || Math.abs(az) > AZ_HALF) return;
        seen.add(id);

        // Compute target ground track / heading vector from consecutive position samples
        let trackHdg = null;
        const u = multiplayer.users && multiplayer.users[id];
        if (u && u.htr && u.htr[0] != null) {
          trackHdg = u.htr[0];
        } else if (trackVelCache[id]) {
          const prev = trackVelCache[id];
          const dtS = (now - prev.ts) / 1000;
          if (dtS > 0.35) {
            const movedM = haversineM(prev.lat, prev.lon, lla.lat, lla.lon);
            if (movedM > 5) {
              prev.hdg = calcBearingDeg(prev.lat, prev.lon, lla.lat, lla.lon);
            }
            prev.lat = lla.lat;
            prev.lon = lla.lon;
            prev.ts = now;
          }
          trackHdg = prev.hdg;
        } else {
          trackVelCache[id] = { lat: lla.lat, lon: lla.lon, ts: now, hdg: null };
        }

        const px = azToX(az);
        const py = rangeToY(distM / rangeM);
        const isLocked = Boolean(lockedPlayer && lockedPlayer.id === id);
        // In TWS / STT or on sweep pass, keep target fresh like real DCS trackfile
        if (isLocked || radarScanMode === 'TWS' || Math.abs(px - sweepX) < 28 || !radarBlipPaint[id]) {
          radarBlipPaint[id] = {
            id,
            x: px, y: py,
            callsign: callsign.substring(0, 8),
            marker,
            alt: lla.altMeters || 0,
            distM,
            brgDeg: calcBearingDeg(myLLA[0], myLLA[1], lla.lat, lla.lon),
            relHdgRad: trackHdg != null ? ((trackHdg - myHdg) * Math.PI) / 180 : null,
            trackHdg,
            paintTime: now,
          };
        }
      });

      Object.keys(radarBlipPaint).forEach(id => {
        if (!seen.has(id) && (!lockedPlayer || lockedPlayer.id !== id)) {
          if (now - radarBlipPaint[id].paintTime > 3000) delete radarBlipPaint[id];
        }
      });
    }

    function drawBezel(rangeNM, modeLabel) {
      rctx.fillStyle = '#38aa54';
      rctx.font = '10px "Consolas", monospace';

      // Top FCR OSB labels
      rctx.textAlign = 'left';
      rctx.fillText(modeLabel, 6, 12);
      rctx.fillText('CRM', 38, 12);
      rctx.textAlign = 'right';
      rctx.fillText(`R${rangeNM}`, RW - 6, 12);
      rctx.textAlign = 'left';

      // Antenna elevation scale bar on left
      for (let k = 0; k < 5; k++) {
        const by = 40 + k * 45;
        rctx.strokeStyle = '#1b5c2b';
        rctx.beginPath(); rctx.moveTo(0, by); rctx.lineTo(5, by); rctx.stroke();
      }
      rctx.fillStyle = '#55dd72';
      rctx.fillText('=', 1, RH * 0.45);

      // Bottom DCS FCR bezel bar
      rctx.strokeStyle = '#14441f';
      rctx.lineWidth = 1;
      rctx.beginPath(); rctx.moveTo(0, RH + 1); rctx.lineTo(RW, RH + 1); rctx.stroke();

      const hdg = Math.round((geofs.aircraft.instance.htr && geofs.aircraft.instance.htr[0]) || 0);
      const spdKts = Math.round((geofs.aircraft.instance.groundSpeed || 0) * 1.94384);
      const mach = (geofs.aircraft.instance.trueSpeed ? geofs.aircraft.instance.trueSpeed / 340.3 : 0).toFixed(2);
      const alt = Math.round((geofs.aircraft.instance.llaLocation[2] || 0) * 3.28084);

      rctx.fillStyle = '#55dd72';
      rctx.fillText(`HDG ${String(hdg).padStart(3, '0')}\u00B0`, 6, RH + 18);
      rctx.fillText(`M${mach}  ${spdKts}KT`, RW * 0.34, RH + 18);
      rctx.fillText(`${alt}FT`, RW - 58, RH + 18);

      if (lockedPlayer && radarBlipPaint[lockedPlayer.id]) {
        const b = radarBlipPaint[lockedPlayer.id];
        const nm = (b.distM / 1852).toFixed(1);
        const tAltK = Math.round((b.alt * 3.28084) / 1000);
        let aspectTag = 'TRK';
        if (b.trackHdg != null) {
          const diff = Math.abs((((b.trackHdg - b.brgDeg) + 540) % 360) - 180);
          aspectTag = diff > 130 ? 'HOT' : diff < 50 ? 'COLD' : 'FLANK';
        }
        rctx.fillStyle = '#ff6b6b';
        rctx.fillText(`BUG ${b.callsign}  BRAA ${String(Math.round(b.brgDeg)).padStart(3, '0')}/${nm}NM  ${tAltK}K ${aspectTag}`, 6, RH + 36);
      } else {
        rctx.fillStyle = '#38aa54';
        rctx.fillText(`4B A60\u00B0  CLICK CONTACT TO BUG/LOCK`, 6, RH + 36);
      }
    }

    function drawBlipRich(id, b, alpha, now) {
      rctx.save();
      rctx.globalAlpha = alpha;
      const altThousands = Math.max(0, Math.round((b.alt * 3.28084) / 1000));
      const altTag = String(altThousands).padStart(2, '0');
      const isLocked = Boolean(lockedPlayer && lockedPlayer.id === id);

      if (isLocked) {
        // DCS STT / Bugged Target: bright red-amber diamond/circle + box + velocity vector
        rctx.strokeStyle = '#ff5555';
        rctx.fillStyle = '#ff5555';
        rctx.lineWidth = 1.4;
        rctx.strokeRect(b.x - 6, b.y - 6, 12, 12);
        if (Math.sin(now / 190) > -0.2) {
          rctx.beginPath();
          rctx.arc(b.x, b.y, 10, 0, Math.PI * 2);
          rctx.stroke();
        }
        if (b.relHdgRad != null) {
          rctx.beginPath();
          rctx.moveTo(b.x, b.y);
          rctx.lineTo(b.x + Math.sin(b.relHdgRad) * 16, b.y - Math.cos(b.relHdgRad) * 16);
          rctx.stroke();
        }
        rctx.font = 'bold 10px "Consolas", monospace';
        rctx.fillStyle = '#ff8888';
        rctx.fillText(`${altTag} ${b.callsign}`, b.x + 12, b.y + 3);
      } else if (radarScanMode === 'TWS') {
        // DCS TWS Trackfile: filled square + heading velocity vector + 2-digit altitude
        rctx.fillStyle = '#6bff85';
        rctx.strokeStyle = '#6bff85';
        rctx.lineWidth = 1.2;
        rctx.fillRect(b.x - 3.5, b.y - 3.5, 7, 7);
        if (b.relHdgRad != null) {
          rctx.beginPath();
          rctx.moveTo(b.x, b.y);
          rctx.lineTo(b.x + Math.sin(b.relHdgRad) * 14, b.y - Math.cos(b.relHdgRad) * 14);
          rctx.stroke();
        }
        rctx.font = '9px "Consolas", monospace';
        rctx.fillText(altTag, b.x - 6, b.y + 13);
        rctx.fillStyle = 'rgba(107, 255, 133, 0.8)';
        rctx.fillText(b.callsign, b.x + 7, b.y + 3);
      } else {
        // RWS Search Return: clean horizontal brick + altitude tag
        rctx.fillStyle = '#6bff85';
        rctx.fillRect(b.x - 4, b.y - 2, 8, 4);
        rctx.font = '9px "Consolas", monospace';
        rctx.fillText(`${altTag} ${b.callsign}`, b.x + 7, b.y + 3);
      }
      rctx.restore();
    }

    function isElementTrulyVisible(el) {
      if (!el || !el.isConnected) return false;
      const ownCs = window.getComputedStyle(el);
      if (el.offsetParent === null && ownCs.position !== 'fixed') return false;
      let cur = el;
      while (cur && cur !== document.body && cur.nodeType === 1) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        if ((cs.overflow === 'hidden' || cs.overflowX === 'hidden') && cur.getBoundingClientRect().width < 40) return false;
        if ((cs.overflow === 'hidden' || cs.overflowY === 'hidden') && cur.getBoundingClientRect().height < 40) return false;
        cur = cur.parentElement;
      }
      return true;
    }

    function rectsOverlap(a, b) {
      if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
      return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
    }

    // Never mutate GeoFS UI/Map DOM z-index (doing so traps GeoFS map stacking contexts & breaks opacity/buttons).
    // Instead, cleanly step addon widgets aside whenever an open GeoFS menu or Nav Map overlaps them.
    let hiddenRwrByGeofsOverlay = false;
    let hiddenHudByGeofsMap = false;
    function enforceLayerBelowGeofsUi() {
      const openPanels = document.querySelectorAll(
        '.geofs-map-viewport, .geofs-map-container, .geofs-map-list, ' +
        '.leaflet-container, .geofs-list, .geofs-preference-list'
      );
      let blocksRadar = false;
      let blocksRwr = false;
      let blocksArm = false;
      let fullscreenMapOpen = false;
      const rRect = (!radarContainerHidden && radarContainer.style.display !== 'none')
        ? radarContainer.getBoundingClientRect()
        : null;
      const wRect = (typeof rwrContainer !== 'undefined' && !rwrContainerHidden && rwrContainer.style.display !== 'none')
        ? rwrContainer.getBoundingClientRect()
        : null;
      const aRect = (armPanel && armPanel.style.display === 'block')
        ? armPanel.getBoundingClientRect()
        : null;

      openPanels.forEach(el => {
        if (!isElementTrulyVisible(el)) return;
        const st = window.getComputedStyle(el);
        if (st.pointerEvents === 'none') return;
        const rect = el.getBoundingClientRect();
        if (rect.width < 120 || rect.height < 120) return;
        if (rect.right <= 10 || rect.left >= window.innerWidth - 10) return;
        if (rect.bottom <= 10 || rect.top >= window.innerHeight - 10) return;

        const isMapNode =
          el.classList.contains('leaflet-container') ||
          el.classList.contains('geofs-map-viewport') ||
          el.classList.contains('geofs-map-container');

        if (isMapNode && rect.width >= window.innerWidth * 0.65 && rect.height >= window.innerHeight * 0.65) {
          fullscreenMapOpen = true;
        }

        if (rRect && rectsOverlap(rect, rRect)) blocksRadar = true;
        if (wRect && rectsOverlap(rect, wRect)) blocksRwr = true;
        if (isMapNode && aRect && rectsOverlap(rect, aRect)) blocksArm = true;
      });

      if (blocksRadar && !hiddenByGeofsOverlay) {
        hiddenByGeofsOverlay = true;
        radarContainer.style.visibility = 'hidden';
        radarContainer.style.pointerEvents = 'none';
      } else if (!blocksRadar && hiddenByGeofsOverlay) {
        hiddenByGeofsOverlay = false;
        radarContainer.style.visibility = 'visible';
        radarContainer.style.pointerEvents = 'auto';
      }

      hiddenRwrByGeofsOverlay = blocksRwr;
      if (typeof rwrContainer !== 'undefined') {
        rwrContainer.style.visibility = blocksRwr ? 'hidden' : 'visible';
        rwrContainer.style.pointerEvents = blocksRwr ? 'none' : 'auto';
      }

      if (armPanel) {
        armPanel.style.visibility = blocksArm ? 'hidden' : 'visible';
        armPanel.style.pointerEvents = blocksArm ? 'none' : 'auto';
      }

      if (fullscreenMapOpen !== hiddenHudByGeofsMap) {
        hiddenHudByGeofsMap = fullscreenMapOpen;
        dcsHudCanvas.style.visibility = fullscreenMapOpen ? 'hidden' : 'visible';
      }
    }

    function radarTick() {
      radarFrameCount++;
      if (radarFrameCount % 15 === 0) enforceLayerBelowGeofsUi();
      if (!radarVis) { requestAnimationFrame(radarTick); return; }
      if (radarFrameCount % 5 === 0) updateBScopeBlips();

      rctx.fillStyle = '#010b04';
      rctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // DCS FCR Azimuth / Range Grid
      rctx.strokeStyle = '#0c3016'; rctx.lineWidth = 0.7;
      const rangeNM = RANGES_NM[rangeIdx];
      for (let i = 1; i <= 4; i++) {
        const y = RH - (i / 4) * RH;
        rctx.beginPath(); rctx.moveTo(0, y); rctx.lineTo(RW, y); rctx.stroke();
        rctx.fillStyle = '#2d7a40'; rctx.font = '9px "Consolas", monospace';
        rctx.fillText(String(Math.round(rangeNM * i / 4)), 4, y + 10);
      }
      for (let az = -AZ_HALF; az <= AZ_HALF; az += 30) {
        const x = azToX(az);
        rctx.beginPath(); rctx.moveTo(x, 16); rctx.lineTo(x, RH); rctx.stroke();
        rctx.fillStyle = '#2d7a40'; rctx.font = '9px "Consolas", monospace'; rctx.textAlign = 'center';
        if (az !== 0) rctx.fillText((az > 0 ? '+' : '') + az + '\u00B0', x, RH - 4);
        rctx.textAlign = 'left';
      }

      // Sweep beam (RWS) or subtle scan bar (TWS)
      const sweepGrad = rctx.createLinearGradient(sweepX - 24 * sweepDir, 0, sweepX, 0);
      sweepGrad.addColorStop(0, 'rgba(70, 255, 115, 0)');
      sweepGrad.addColorStop(1, 'rgba(70, 255, 115, 0.14)');
      rctx.fillStyle = sweepGrad;
      rctx.fillRect(Math.min(sweepX, sweepX - 24 * sweepDir), 16, 24, RH - 16);
      rctx.strokeStyle = 'rgba(107, 255, 133, 0.55)'; rctx.lineWidth = 1;
      rctx.beginPath(); rctx.moveTo(sweepX, 16); rctx.lineTo(sweepX, RH); rctx.stroke();

      const now = performance.now();
      let modeLabel = radarScanMode;
      Object.entries(radarBlipPaint).forEach(([id, b]) => {
        if (lockedPlayer && lockedPlayer.id === id) modeLabel = 'STT';
        const age = (now - b.paintTime) / 1000;
        const alpha = (lockedPlayer && lockedPlayer.id === id) || radarScanMode === 'TWS'
          ? 0.95
          : Math.max(0.25, 1 - age / 3.5);
        drawBlipRich(id, b, alpha, now);
      });

      // Ownship FCR bottom triangle
      rctx.strokeStyle = '#6bff85'; rctx.lineWidth = 1.2;
      rctx.beginPath();
      rctx.moveTo(RW / 2, RH - 10);
      rctx.lineTo(RW / 2 - 5, RH - 2);
      rctx.lineTo(RW / 2 + 5, RH - 2);
      rctx.closePath();
      rctx.stroke();

      drawBezel(rangeNM, modeLabel);

      // Lightweight CRT scanline pass (zero pixel readback lag)
      scanLineOffset = (scanLineOffset + 0.3) % 4;
      rctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      for (let sy = scanLineOffset; sy < CANVAS_H; sy += 4) {
        rctx.fillRect(0, sy, CANVAS_W, 1);
      }

      sweepX += SWEEP_SPEED * sweepDir;
      if (sweepX >= RW) { sweepX = RW; sweepDir = -1; }
      if (sweepX <= 0)  { sweepX = 0;  sweepDir =  1; }

      const cnt = Object.keys(radarBlipPaint).length;
      document.getElementById('rdr-count').textContent = `${cnt} TRACK${cnt !== 1 ? 'S' : ''}`;
      if (lockedPlayer && radarBlipPaint[lockedPlayer.id]) {
        const b = radarBlipPaint[lockedPlayer.id];
        document.getElementById('rdr-braa').textContent =
          `STT ${(b.distM / 1852).toFixed(1)}NM`;
        document.getElementById('rdr-braa').style.color = '#ff7777';
      } else {
        document.getElementById('rdr-braa').textContent = `${modeLabel} READY`;
        document.getElementById('rdr-braa').style.color = '#55dd72';
      }

      requestAnimationFrame(radarTick);
    }

    // Click on a radar blip to directly lock/bug or unlock it
    radarCanvas.addEventListener('click', e => {
      const rect = radarCanvas.getBoundingClientRect();
      const cx = (e.clientX - rect.left) * (CANVAS_W / rect.width);
      const cy = (e.clientY - rect.top) * (CANVAS_H / rect.height);
      if (cy > RH) return;

      let clicked = null, bestD = 22;
      Object.entries(radarBlipPaint).forEach(([id, b]) => {
        const d = Math.hypot(cx - b.x, cy - b.y);
        if (d < bestD) { bestD = d; clicked = { id, callsign: b.callsign, marker: b.marker, distM: b.distM }; }
      });

      if (clicked) {
        if (clicked.distM > RANGE_M) {
          showNotif(`FCR: ${clicked.callsign} >${RANGE_M / 1000}KM (OUT OF LOCK RANGE)`, '#ffcc44');
          return;
        }
        if (!armed) toggleArm();
        lockOn({ id: clicked.id, callsign: clicked.callsign, marker: clicked.marker }, true);
        showNotif(`FCR STT LOCK - ${clicked.callsign}`, '#6bff85', 'radar_lock');
      } else if (lockedPlayer) {
        unlock();
      }
    });

    function syncFcrModeButtons() {
      const acmBtn = document.getElementById('rdr-acm-btn');
      const hudBtn = document.getElementById('rdr-hud-btn');
      const brtBtn = document.getElementById('rdr-brt-btn');
      const cmsBtn = document.getElementById('rdr-cms-btn');
      if (acmBtn) {
        acmBtn.textContent = isAnyGunMode()
          ? (weaponMode === 'dogfight' ? 'DGF' : 'STD')
          : (acmMode === 'VS' ? 'VS' : 'BOR');
        acmBtn.style.color = (acmMode === 'VS' || weaponMode === 'dogfight') ? '#99ffaa' : '#6bff85';
      }
      if (hudBtn) {
        const hudTags = ['DAY', 'HIC', 'AMB'];
        hudBtn.textContent = hudTags[hudThemeIdx] || 'DAY';
        hudBtn.style.color = hudThemeIdx === 2 ? '#ffb84d' : '#6bff85';
      }
      if (brtBtn) {
        brtBtn.textContent = `${Math.round(hudBrightness * 100)}%`;
      }
      if (cmsBtn) {
        cmsBtn.textContent = CMS_MODES[cmsModeIdx] || 'F+C';
      }
    }
    syncFcrModeButtons();

    document.getElementById('rdr-mode-btn').addEventListener('click', () => {
      radarScanMode = radarScanMode === 'TWS' ? 'RWS' : 'TWS';
      document.getElementById('rdr-mode-btn').textContent = radarScanMode;
    });
    document.getElementById('rdr-acm-btn').addEventListener('click', () => { toggleAcmMode(); });
    document.getElementById('rdr-hud-btn').addEventListener('click', () => { cycleHudTheme(); });
    document.getElementById('rdr-brt-btn').addEventListener('click', () => { cycleHudBrightness(); });
    document.getElementById('rdr-cms-btn').addEventListener('click', () => { cycleCmsMode(); });
    document.getElementById('rdr-rng-btn').addEventListener('click', () => {
      rangeIdx = (rangeIdx + 1) % RANGES_NM.length;
      document.getElementById('rdr-range').textContent = RANGES_NM[rangeIdx] + 'NM';
      Object.keys(radarBlipPaint).forEach(k => delete radarBlipPaint[k]);
    });
    document.getElementById('rdr-tog-btn').addEventListener('click', () => {
      radarVis = !radarVis;
      radarCanvas.style.display  = radarVis ? 'block' : 'none';
      radarFooter.style.display  = radarVis ? 'flex'  : 'none';
      document.getElementById('rdr-tog-btn').textContent = radarVis ? 'HID' : 'SHW';
    });

    let rdrDrag = false, rdrDX = 0, rdrDY = 0;
    radarHeader.addEventListener('mousedown', e => {
      if (e.target && e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = radarContainer.getBoundingClientRect();
      rdrDrag = true;
      rdrDX = e.clientX - rect.left;
      rdrDY = e.clientY - rect.top;
    });
    window.addEventListener('mousemove', e => {
      if (!rdrDrag) return;
      const maxLeft = Math.max(0, window.innerWidth - radarContainer.offsetWidth);
      const maxTop  = Math.max(0, window.innerHeight - radarContainer.offsetHeight);
      const nextLeft = Math.max(0, Math.min(maxLeft, e.clientX - rdrDX));
      const nextTop  = Math.max(0, Math.min(maxTop, e.clientY - rdrDY));
      radarContainer.style.left   = nextLeft + 'px';
      radarContainer.style.right  = 'auto';
      radarContainer.style.bottom = 'auto';
      radarContainer.style.top    = nextTop + 'px';
    });
    window.addEventListener('mouseup', () => { rdrDrag = false; });

    requestAnimationFrame(radarTick);

    // -- THREAT SCOPE (360-degree Circular Radar Warning Scope) -------------
    const RWR_RANGE_M = 35000;
    const RWR_SIZE    = 146;
    const RWR_CX      = RWR_SIZE / 2;
    const RWR_CY      = RWR_SIZE / 2;
    const RWR_RADIUS  = 64;
    let rwrVis = true;
    let rwrUserDragged = false;
    const rwrKnownThreats = new Set();

    const rwrContainer = document.createElement('div');
    Object.assign(rwrContainer.style, {
      position: 'fixed',
      top: '38px',
      left: '386px',
      right: 'auto', bottom: 'auto',
      display: 'block', visibility: 'visible', opacity: '1',
      zIndex: '26', fontFamily: '"Consolas", "Lucida Console", monospace', userSelect: 'none',
      pointerEvents: 'auto',
      background: 'rgba(0, 10, 4, 0.92)',
      padding: '8px',
      border: '1px solid #1b4d24',
      boxShadow: '0 0 12px rgba(0, 255, 90, 0.08)',
    });
    document.body.appendChild(rwrContainer);

    function positionRwrDefault() {
      if (rwrUserDragged) return;
      const vw = Math.max(320, window.innerWidth || 1280);
      const vh = Math.max(240, window.innerHeight || 720);
      const rwrBelowRadar = vh >= 820;
      const targetLeft = rwrBelowRadar ? 14 : Math.min(386, Math.max(8, vw - 174));
      const targetTop  = rwrBelowRadar ? Math.min(444, Math.max(38, vh - 195)) : 38;
      rwrContainer.style.left   = targetLeft + 'px';
      rwrContainer.style.top    = targetTop + 'px';
      rwrContainer.style.right  = 'auto';
      rwrContainer.style.bottom = 'auto';
    }
    positionRwrDefault();
    setTimeout(positionRwrDefault, 600);
    window.addEventListener('resize', positionRwrDefault);

    const rwrHeader = document.createElement('div');
    Object.assign(rwrHeader.style, {
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      color: '#6bff85', fontSize: '10px', letterSpacing: '1px',
      marginBottom: '4px', borderBottom: '1px solid #0e3818',
      paddingBottom: '3px', cursor: 'move',
    });
    rwrHeader.innerHTML =
      `<span>THREAT &middot; <b id="rwr-state-lbl" style="color:#6bff85;font-weight:normal">SCAN</b></span>` +
      `<button id="rwr-tog-btn" title="Collapse/Expand Threat Scope [\\]" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:1px 5px;cursor:pointer">HID</button>`;
    rwrContainer.appendChild(rwrHeader);

    const rwrCanvas = document.createElement('canvas');
    rwrCanvas.width = RWR_SIZE; rwrCanvas.height = RWR_SIZE;
    rwrCanvas.style.display = 'block';
    rwrContainer.appendChild(rwrCanvas);
    const wctx = rwrCanvas.getContext('2d');

    const rwrTogBtn = rwrHeader.querySelector('#rwr-tog-btn');
    const rwrStateLblEl = rwrHeader.querySelector('#rwr-state-lbl');
    if (rwrTogBtn) {
      rwrTogBtn.addEventListener('click', () => {
        rwrVis = !rwrVis;
        rwrCanvas.style.display = rwrVis ? 'block' : 'none';
        rwrTogBtn.textContent = rwrVis ? 'HID' : 'SHW';
      });
    }

    let rwrDrag = false, rwrDX = 0, rwrDY = 0;
    rwrHeader.addEventListener('mousedown', e => {
      if (e.target && e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = rwrContainer.getBoundingClientRect();
      rwrDrag = true;
      rwrUserDragged = true;
      rwrDX = e.clientX - rect.left;
      rwrDY = e.clientY - rect.top;
    });
    window.addEventListener('mousemove', e => {
      if (!rwrDrag) return;
      const maxLeft = Math.max(0, window.innerWidth - rwrContainer.offsetWidth);
      const maxTop  = Math.max(0, window.innerHeight - rwrContainer.offsetHeight);
      rwrContainer.style.left   = Math.max(0, Math.min(maxLeft, e.clientX - rwrDX)) + 'px';
      rwrContainer.style.right  = 'auto';
      rwrContainer.style.bottom = 'auto';
      rwrContainer.style.top    = Math.max(0, Math.min(maxTop, e.clientY - rwrDY)) + 'px';
    });
    window.addEventListener('mouseup', () => { rwrDrag = false; });

    let rwrFrame = 0;
    let cachedRwrEmitters = [];
    let cachedRwrMissiles = [];

    function updateRwrContacts(now) {
      const ac = geofs.aircraft && geofs.aircraft.instance;
      const myLLA = ac && ac.llaLocation;
      if (!myLLA || !isValidLLA(myLLA[0], myLLA[1], myLLA[2])) return;
      const myHdg = (ac.htr && ac.htr[0]) || 0;
      const nowEpoch = Date.now();
      const targets = getAllTargets();
      const nextList = [];

      // Prune expired remote radar locks & stale inbound missiles
      remoteRadarLocks.forEach((lk, key) => {
        if (nowEpoch > lk.expiresAt) remoteRadarLocks.delete(key);
      });
      remoteInboundMissiles.forEach((msl, id) => {
        if (nowEpoch - msl.updatedAt > 12000) {
          remoteInboundMissiles.delete(id);
          cleanupRemoteMissileVisual(id);
        }
      });

      const chaffSpoofing = (nowEpoch - lastChaffSpoofTs) < 3500;
      let hasRealRadarLock = false;
      let topLockCaller = '';

      // Build passive contact list & tag ONLY contacts that actually hold a real addon radar lock
      targets.forEach(t => {
        const distM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
        if (distM > RWR_RANGE_M) return;

        const brgToTgt = calcBearingDeg(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
        const relAzRad = ((brgToTgt - myHdg) * Math.PI) / 180;

        let isRealLockedByThisContact = false;
        remoteRadarLocks.forEach(lk => {
          if ((lk.shooterId && String(lk.shooterId) === String(t.id)) ||
              (lk.shooterCallsign && lk.shooterCallsign.toUpperCase() === t.callsign.toUpperCase())) {
            isRealLockedByThisContact = true;
          }
        });

        if (isRealLockedByThisContact) {
          hasRealRadarLock = true;
          if (!topLockCaller) topLockCaller = t.callsign;
        }

        const radiusFrac = isRealLockedByThisContact
          ? 0.28 + Math.min(1, distM / 20000) * 0.24
          : 0.56 + Math.min(1, distM / RWR_RANGE_M) * 0.34;

        nextList.push({
          id: t.id,
          tag: t.callsign.replace(/[^A-Za-z0-9]/g, '').substring(0, 2).toUpperCase() || '29',
          relAzRad,
          radiusFrac,
          isSpike: isRealLockedByThisContact,
          distM,
        });
      });

      cachedRwrEmitters = nextList;

      // Also check any remote radar lock whose shooter is beyond GeoFS marker list
      if (!hasRealRadarLock && remoteRadarLocks.size > 0) {
        const firstLk = remoteRadarLocks.values().next().value;
        if (firstLk) {
          hasRealRadarLock = true;
          topLockCaller = firstLk.shooterCallsign || 'HOSTILE';
        }
      }

      // Analyze real inbound missiles fired by other multiplayer addon users
      const inboundList = [];
      let topMsl = null;
      remoteInboundMissiles.forEach(msl => {
        let dM = msl.distM || 0;
        let relAzRad = 0;
        if (msl.lla && isValidLLA(msl.lla[0], msl.lla[1], msl.lla[2])) {
          const dHoriz = haversineM(myLLA[0], myLLA[1], msl.lla[0], msl.lla[1]);
          const dZ = (msl.lla[2] || 0) - myLLA[2];
          dM = Math.hypot(dHoriz, dZ);
          const brg = calcBearingDeg(myLLA[0], myLLA[1], msl.lla[0], msl.lla[1]);
          relAzRad = ((brg - myHdg) * Math.PI) / 180;
        }
        const radiusFrac = Math.max(0.16, Math.min(0.92, dM / 25000));
        const rec = { ...msl, distM: dM, relAzRad, radiusFrac };
        inboundList.push(rec);
        if (!topMsl || rec.etaSec < topMsl.etaSec || (rec.isPitbull && !topMsl.isPitbull)) {
          topMsl = rec;
        }
      });
      cachedRwrMissiles = inboundList;

      // Generate exact Fox 1 / Fox 2 / Fox 3 HUD & Threat Scope notifications ONLY from real missiles/locks
      if (topMsl) {
        const nmStr = (topMsl.distM / 1852).toFixed(1);
        const etaStr = `${Math.max(1, Math.round(topMsl.etaSec || 1))}S`;
        if (topMsl.fox === 2) {
          rwrThreatAlert = {
            type: 'FOX 2',
            cmd: 'FLARES',
            text: `FOX 2 INBOUND (${topMsl.missileName}) ${nmStr}NM T-${etaStr} -> POP FLARES!`,
            color: '#ffcc44',
          };
        } else if (topMsl.fox === 1) {
          rwrThreatAlert = {
            type: 'FOX 1',
            cmd: 'CHAFF',
            text: `FOX 1 INBOUND (${topMsl.missileName}) ${nmStr}NM T-${etaStr} -> POP CHAFF!`,
            color: '#ff5c5c',
          };
        } else {
          rwrThreatAlert = {
            type: 'FOX 3',
            cmd: 'CHAFF',
            text: topMsl.isPitbull
              ? `PITBULL FOX 3 (${topMsl.missileName}) ${nmStr}NM T-${etaStr} -> POP CHAFF!`
              : `FOX 3 LAUNCH (${topMsl.missileName}) ${nmStr}NM T-${etaStr} -> NOTCH / CHAFF`,
            color: topMsl.isPitbull ? '#ff4444' : '#ff9933',
          };
        }
      } else if (hasRealRadarLock) {
        rwrThreatAlert = {
          type: 'LOCK',
          cmd: 'CHAFF',
          text: `RDR LOCK: ${topLockCaller}`,
          color: '#ffaa33',
        };
      } else {
        rwrThreatAlert = null;
      }

      if (rwrStateLblEl) {
        if (topMsl) {
          rwrStateLblEl.textContent = `FOX ${topMsl.fox}!`;
          rwrStateLblEl.style.color = topMsl.fox === 2 ? '#ffcc44' : '#ff5555';
        } else if (hasRealRadarLock) {
          rwrStateLblEl.textContent = 'LOCK!';
          rwrStateLblEl.style.color = '#ff5555';
        } else if (chaffSpoofing) {
          rwrStateLblEl.textContent = 'CHAF';
          rwrStateLblEl.style.color = '#99ddff';
        } else {
          rwrStateLblEl.textContent = 'SCAN';
          rwrStateLblEl.style.color = '#6bff85';
        }
      }

      if (armed && !rwrContainerHidden && (topMsl || hasRealRadarLock)) {
        playRwrChirp('lock');
      }
    }

    function rwrTick(now) {
      try {
        // Keep Threat Scope mounted & visible unless intentionally hidden by user or covered by GeoFS map
        if (!rwrContainer.isConnected && document.body) {
          document.body.appendChild(rwrContainer);
        }
        if (!rwrContainerHidden) {
          if (rwrContainer.style.display === 'none') rwrContainer.style.display = 'block';
          if (!hiddenRwrByGeofsOverlay) {
            if (rwrContainer.style.visibility !== 'visible') rwrContainer.style.visibility = 'visible';
            if (rwrContainer.style.pointerEvents !== 'auto') rwrContainer.style.pointerEvents = 'auto';
          }
        }

        rwrFrame++;
        if (rwrFrame % 6 === 0) updateRwrContacts(now);
        if (rwrVis && !rwrContainerHidden) {
          wctx.fillStyle = '#010b04';
          wctx.fillRect(0, 0, RWR_SIZE, RWR_SIZE);

          // Outer ring & inner lethality ring + quadrant ticks
          wctx.strokeStyle = '#195c2b';
          wctx.lineWidth = 1;
          wctx.beginPath(); wctx.arc(RWR_CX, RWR_CY, RWR_RADIUS, 0, Math.PI * 2); wctx.stroke();
          wctx.beginPath(); wctx.arc(RWR_CX, RWR_CY, RWR_RADIUS * 0.52, 0, Math.PI * 2); wctx.stroke();
          wctx.beginPath();
          wctx.moveTo(RWR_CX - RWR_RADIUS, RWR_CY); wctx.lineTo(RWR_CX - 12, RWR_CY);
          wctx.moveTo(RWR_CX + 12, RWR_CY); wctx.lineTo(RWR_CX + RWR_RADIUS, RWR_CY);
          wctx.moveTo(RWR_CX, RWR_CY - RWR_RADIUS); wctx.lineTo(RWR_CX, RWR_CY - 12);
          wctx.moveTo(RWR_CX, RWR_CY + 12); wctx.lineTo(RWR_CX, RWR_CY + RWR_RADIUS);
          wctx.stroke();

          // Clock orientation cues (12, 3, 6, 9 o'clock relative to ownship nose)
          wctx.fillStyle = 'rgba(107, 255, 133, 0.45)';
          wctx.font = '8px "Consolas", monospace';
          wctx.textAlign = 'center';
          wctx.textBaseline = 'middle';
          wctx.fillText('12', RWR_CX, RWR_CY - RWR_RADIUS + 6);
          wctx.fillText('6',  RWR_CX, RWR_CY + RWR_RADIUS - 6);
          wctx.fillText('3',  RWR_CX + RWR_RADIUS - 6, RWR_CY);
          wctx.fillText('9',  RWR_CX - RWR_RADIUS + 6, RWR_CY);

          // Center rotating heartbeat dot + mini jet silhouette pointing 12 o'clock
          const hbA = (now / 450) % (Math.PI * 2);
          wctx.fillStyle = '#6bff85';
          wctx.beginPath();
          wctx.arc(RWR_CX + Math.cos(hbA) * 7, RWR_CY + Math.sin(hbA) * 7, 1.3, 0, Math.PI * 2);
          wctx.fill();
          wctx.strokeStyle = '#6bff85';
          wctx.lineWidth = 1.2;
          wctx.beginPath();
          wctx.moveTo(RWR_CX, RWR_CY - 5); wctx.lineTo(RWR_CX, RWR_CY + 5);
          wctx.moveTo(RWR_CX - 5, RWR_CY + 1); wctx.lineTo(RWR_CX + 5, RWR_CY + 1);
          wctx.moveTo(RWR_CX - 2.5, RWR_CY + 4.5); wctx.lineTo(RWR_CX + 2.5, RWR_CY + 4.5);
          wctx.stroke();

          // Plot passive aircraft & real radar locks
          cachedRwrEmitters.forEach(em => {
            const ex = RWR_CX + Math.sin(em.relAzRad) * (em.radiusFrac * RWR_RADIUS);
            const ey = RWR_CY - Math.cos(em.relAzRad) * (em.radiusFrac * RWR_RADIUS);

            wctx.save();
            if (em.isSpike) {
              const flash = Math.sin(now / 120) > -0.25;
              const col = flash ? '#ff5555' : '#ffaa33';
              wctx.strokeStyle = 'rgba(255, 85, 85, 0.45)';
              wctx.lineWidth = 1;
              wctx.setLineDash([3, 3]);
              wctx.beginPath();
              wctx.moveTo(RWR_CX, RWR_CY);
              wctx.lineTo(ex, ey);
              wctx.stroke();
              wctx.setLineDash([]);

              wctx.strokeStyle = col;
              wctx.fillStyle   = col;
              wctx.lineWidth = 1.2;
              wctx.beginPath();
              wctx.moveTo(ex, ey - 10); wctx.lineTo(ex + 10, ey);
              wctx.lineTo(ex, ey + 10); wctx.lineTo(ex - 10, ey);
              wctx.closePath();
              wctx.stroke();
              wctx.beginPath();
              wctx.moveTo(ex - 4, ey - 12); wctx.lineTo(ex, ey - 16); wctx.lineTo(ex + 4, ey - 12);
              wctx.stroke();
            } else {
              wctx.fillStyle = '#6bff85';
              wctx.strokeStyle = '#6bff85';
              wctx.lineWidth = 1;
              wctx.beginPath();
              wctx.moveTo(ex - 4, ey - 7); wctx.lineTo(ex, ey - 10); wctx.lineTo(ex + 4, ey - 7);
              wctx.stroke();
            }
            wctx.font = 'bold 9px "Consolas", monospace';
            wctx.textAlign = 'center';
            wctx.textBaseline = 'middle';
            wctx.fillText(em.tag, ex, ey + 1);
            wctx.restore();
          });

          // Plot real incoming Fox 1 / Fox 2 / Fox 3 missiles on Threat Scope
          cachedRwrMissiles.forEach(msl => {
            const mx = RWR_CX + Math.sin(msl.relAzRad) * (msl.radiusFrac * RWR_RADIUS);
            const my = RWR_CY - Math.cos(msl.relAzRad) * (msl.radiusFrac * RWR_RADIUS);
            const flash = Math.sin(now / 90) > -0.2;
            const col = msl.fox === 2 ? '#ffcc44' : (flash ? '#ff4444' : '#ff9933');
            wctx.save();
            wctx.strokeStyle = col;
            wctx.lineWidth = 1.3;
            wctx.setLineDash([2, 2]);
            wctx.beginPath();
            wctx.moveTo(RWR_CX, RWR_CY);
            wctx.lineTo(mx, my);
            wctx.stroke();
            wctx.setLineDash([]);
            wctx.fillStyle = '#140000';
            wctx.beginPath(); wctx.arc(mx, my, 9, 0, Math.PI * 2); wctx.fill();
            wctx.strokeStyle = col;
            wctx.stroke();
            wctx.fillStyle = col;
            wctx.font = 'bold 8px "Consolas", monospace';
            wctx.textAlign = 'center';
            wctx.textBaseline = 'middle';
            wctx.fillText(`F${msl.fox}`, mx, my + 0.5);
            wctx.restore();
          });
        }
      } catch (e) {}
      requestAnimationFrame(rwrTick);
    }
    requestAnimationFrame(rwrTick);

    // -- EXPLOSION (True 3D Cesium Depth-Tested & Distance-Scaled DCS FX) --
    let explosionSprites = null;
    function getExplosionSprites() {
      if (explosionSprites) return explosionSprites;

      function makeRadialSprite(stops) {
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d');
        const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
        stops.forEach(([pos, col]) => grad.addColorStop(pos, col));
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
        return c;
      }

      const flashTex = makeRadialSprite([
        [0.0,  'rgba(255, 255, 240, 1.0)'],
        [0.25, 'rgba(255, 225, 130, 0.92)'],
        [0.55, 'rgba(255, 130, 25, 0.45)'],
        [1.0,  'rgba(255, 70, 0, 0.0)'],
      ]);

      const fireTex = makeRadialSprite([
        [0.0,  'rgba(255, 235, 150, 0.95)'],
        [0.35, 'rgba(255, 145, 30, 0.85)'],
        [0.7,  'rgba(200, 45, 5, 0.42)'],
        [1.0,  'rgba(90, 15, 0, 0.0)'],
      ]);

      // Billowy dark charcoal/ash puff with subtle organic lumps
      const smokeTex = document.createElement('canvas');
      smokeTex.width = smokeTex.height = 128;
      const sg = smokeTex.getContext('2d');
      const puffs = [
        [64, 64, 52, 0.85], [46, 54, 34, 0.55], [82, 56, 32, 0.55],
        [54, 80, 34, 0.50], [76, 78, 30, 0.50], [64, 42, 30, 0.45],
      ];
      puffs.forEach(([px, py, pr, pa]) => {
        const gr = sg.createRadialGradient(px, py, 2, px, py, pr);
        gr.addColorStop(0.0, `rgba(26, 22, 18, ${pa})`);
        gr.addColorStop(0.55, `rgba(38, 32, 27, ${pa * 0.65})`);
        gr.addColorStop(1.0, 'rgba(20, 18, 15, 0.0)');
        sg.fillStyle = gr;
        sg.fillRect(0, 0, 128, 128);
      });

      explosionSprites = { flashTex, fireTex, smokeTex };
      return explosionSprites;
    }

    function playExplosionSound(distMeters) {
      try {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const atten = Math.max(0.03, Math.min(0.65, 900 / Math.max(distMeters, 250)));
        const nowT  = audioCtx.currentTime;
        const dur   = 1.4;

        const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate);
        const ch  = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.36));
        }
        const src = audioCtx.createBufferSource();
        src.buffer = buf;

        const lp = audioCtx.createBiquadFilter();
        lp.type = 'lowpass';
        // Further explosions sound deeper and more muffled (speed-of-sound atmospheric rolloff)
        const cutoff = Math.max(180, 1400 - distMeters * 0.14);
        lp.frequency.setValueAtTime(cutoff, nowT);
        lp.frequency.exponentialRampToValueAtTime(75, nowT + dur);

        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(atten, nowT);
        gain.gain.exponentialRampToValueAtTime(0.001, nowT + dur);

        src.connect(lp);
        lp.connect(gain);
        gain.connect(audioCtx.destination);
        src.start(nowT);
      } catch (e) {}
    }

    function spawnExplosion(lat, lon, alt) {
      if (!isValidLLA(lat, lon, alt)) return;
      const viewer = geofs.api.viewer;
      const scene  = viewer && viewer.scene;
      if (!scene || (viewer.isDestroyed && viewer.isDestroyed())) return;

      const worldPos = Cesium.Cartesian3.fromDegrees(lon, lat, alt);
      if (!isFiniteVec3(worldPos)) return;

      const camPos = scene.camera && scene.camera.position;
      const camDist = isFiniteVec3(camPos) ? Cesium.Cartesian3.distance(camPos, worldPos) : 5000;
      playExplosionSound(camDist);

      const enu = Cesium.Transforms.eastNorthUpToFixedFrame(worldPos);
      function enuVel(vx, vy, vz) {
        return Cesium.Matrix4.multiplyByPointAsVector(enu, new Cesium.Cartesian3(vx, vy, vz), new Cesium.Cartesian3());
      }
      function rand(a, b) { return a + Math.random() * (b - a); }

      const { flashTex, fireTex, smokeTex } = getExplosionSprites();
      const entities = [];
      const particles = [];

      function addBillboardParticle(tex, opts) {
        const curPos = worldPos.clone();
        const curSize = [opts.startM];
        const curAlpha = [0];
        let ent = null;
        try {
          ent = viewer.entities.add({
            position: new Cesium.CallbackProperty(() => curPos, false),
            billboard: {
              image: tex,
              sizeInMeters: true,
              width: new Cesium.CallbackProperty(() => curSize[0], false),
              height: new Cesium.CallbackProperty(() => curSize[0], false),
              color: new Cesium.CallbackProperty(() => Cesium.Color.WHITE.withAlpha(curAlpha[0]), false),
              rotation: opts.rot || 0,
              disableDepthTestDistance: 0, // Full 3D depth test: own jet & terrain occlude distant blasts properly
            },
          });
          entities.push(ent);
          particles.push({
            ent, curPos, vel: opts.vel, drag: opts.drag, grav: opts.grav,
            curSize, curAlpha, startM: opts.startM, maxM: opts.maxM,
            delay: opts.delay, life: opts.life, peakAt: opts.peakAt, peakAlpha: opts.peakAlpha,
          });
        } catch (e) {}
      }

      // 1. Bright core flash (0.0 -> 0.4s)
      addBillboardParticle(flashTex, {
        vel: enuVel(0, 0, 2), drag: 0.96, grav: 0,
        startM: 14, maxM: 68, delay: 0, life: 0.42, peakAt: 0.14, peakAlpha: 1.0, rot: rand(0, 6.28),
      });

      // 2. Volumetric 3D fireballs (0.0 -> 1.1s)
      for (let i = 0; i < 4; i++) {
        addBillboardParticle(fireTex, {
          vel: enuVel(rand(-18, 18), rand(-18, 18), rand(-4, 20)),
          drag: 0.93, grav: -2,
          startM: rand(12, 20), maxM: rand(44, 72),
          delay: i * 0.03, life: rand(0.65, 1.15), peakAt: 0.16, peakAlpha: 0.92, rot: rand(0, 6.28),
        });
      }

      // 3. Lingering dark smoke cloud puffs in 3D sky (0.08 -> 5.5s)
      for (let i = 0; i < 7; i++) {
        addBillboardParticle(smokeTex, {
          vel: enuVel(rand(-22, 22), rand(-22, 22), rand(6, 28)),
          drag: 0.94, grav: 1.8, // Slight thermal buoyancy lift
          startM: rand(20, 32), maxM: rand(85, 135),
          delay: 0.06 + i * 0.05, life: rand(3.6, 5.6), peakAt: 0.15, peakAlpha: rand(0.65, 0.88), rot: rand(0, 6.28),
        });
      }

      // 4. Falling burning debris & spark points in 3D space (0.0 -> 3.0s)
      const emberNodes = [];
      for (let i = 0; i < 10; i++) {
        const curPos = worldPos.clone();
        const curCol = [Cesium.Color.fromCssColorString('#ffd86b')];
        try {
          const ent = viewer.entities.add({
            position: new Cesium.CallbackProperty(() => curPos, false),
            point: {
              pixelSize: rand(2.5, 4.5),
              color: new Cesium.CallbackProperty(() => curCol[0], false),
              disableDepthTestDistance: 0,
            },
          });
          entities.push(ent);
          emberNodes.push({
            curPos, curCol,
            vel: enuVel(rand(-55, 55), rand(-55, 55), rand(-20, 45)),
            life: rand(1.4, 2.8), delay: rand(0, 0.06),
          });
        } catch (e) {}
      }

      // 5. Optional falling wreckage smoke trail using GeoFS ParticleEmitter
      let wreckEmitter = null;
      const wreckAnchor = { lla: [lat, lon, alt, 0, 0, 0] };
      const wreckPos = worldPos.clone();
      const wreckVel = enuVel(rand(-15, 15), rand(-15, 15), -18);
      try {
        if (geofs.fx && geofs.fx.ParticleEmitter && multiplayer.contrailEmitters && multiplayer.contrailEmitters[1]) {
          wreckEmitter = new geofs.fx.ParticleEmitter(Object.assign({},
            multiplayer.contrailEmitters[1], {
              anchor: wreckAnchor, duration: 3200, rate: 0.08, life: 4500,
              size: [10, 34], startOpacity: 0.78, endOpacity: 0.0,
            }
          ));
        }
      } catch (e) { wreckEmitter = null; }

      const startTs = performance.now();
      let lastTs = startTs;
      let shakeCleared = false;
      const maxLife = 6.0;

      // Only apply subtle camera rumble if explosion is close (< 750m), NEVER miles away
      const closeShakeAmp = camDist < 750 ? (1 - camDist / 750) * 6 : 0;

      function cleanupExplosion() {
        if (viewer && (!viewer.isDestroyed || !viewer.isDestroyed())) {
          entities.forEach(ent => { try { viewer.entities.remove(ent); } catch (e) {} });
        }
        if (wreckEmitter) {
          try { wreckEmitter.rate = 0; } catch (e) {}
          const em = wreckEmitter;
          wreckEmitter = null;
          setTimeout(() => { try { em.destroy(); } catch (e) {} }, 4600);
        }
        if (!shakeCleared && closeShakeAmp > 0) {
          const vp = document.querySelector('.geofs-viewport') || document.body;
          if (vp) vp.style.transform = '';
          shakeCleared = true;
        }
      }

      function stepExplosion(now) {
        if (viewer.isDestroyed && viewer.isDestroyed()) return;
        const t  = Math.max(0, (now - startTs) / 1000);
        const dt = Math.max(0, Math.min((now - lastTs) / 1000, 0.05));
        lastTs   = Math.max(lastTs, now);

        const upVec = safeNormalize(worldPos, 0, 0, 1);

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const lt = t - p.delay;
          if (lt < 0 || lt >= p.life) {
            p.curAlpha[0] = 0;
            continue;
          }
          const prog = lt / p.life;
          const damp = Math.pow(p.drag, dt * 30);
          p.vel.x = p.vel.x * damp + upVec.x * p.grav * dt;
          p.vel.y = p.vel.y * damp + upVec.y * p.grav * dt;
          p.vel.z = p.vel.z * damp + upVec.z * p.grav * dt;
          const nx = p.curPos.x + p.vel.x * dt;
          const ny = p.curPos.y + p.vel.y * dt;
          const nz = p.curPos.z + p.vel.z * dt;
          if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
            p.curPos.x = nx; p.curPos.y = ny; p.curPos.z = nz;
          }
          p.curSize[0] = p.startM + (p.maxM - p.startM) * Math.pow(prog, 0.55);
          const a = prog < p.peakAt
            ? (prog / p.peakAt) * p.peakAlpha
            : Math.max(0, (1 - (prog - p.peakAt) / (1 - p.peakAt)) * p.peakAlpha);
          p.curAlpha[0] = Math.max(0, Math.min(1, a));
        }

        for (let i = 0; i < emberNodes.length; i++) {
          const em = emberNodes[i];
          const lt = t - em.delay;
          if (lt < 0 || lt >= em.life) {
            em.curCol[0] = Cesium.Color.TRANSPARENT;
            continue;
          }
          const prog = lt / em.life;
          const damp = Math.pow(0.97, dt * 30);
          em.vel.x = em.vel.x * damp - upVec.x * 9.8 * dt;
          em.vel.y = em.vel.y * damp - upVec.y * 9.8 * dt;
          em.vel.z = em.vel.z * damp - upVec.z * 9.8 * dt;
          const nx = em.curPos.x + em.vel.x * dt;
          const ny = em.curPos.y + em.vel.y * dt;
          const nz = em.curPos.z + em.vel.z * dt;
          if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
            em.curPos.x = nx; em.curPos.y = ny; em.curPos.z = nz;
          }
          const a = Math.max(0, 1 - prog);
          em.curCol[0] = Cesium.Color.fromBytes(255, Math.round(90 + 135 * (1 - prog)), 30, Math.round(255 * a));
        }

        if (wreckEmitter && t < 3.0) {
          wreckVel.x = wreckVel.x * 0.99 - upVec.x * 9.8 * dt;
          wreckVel.y = wreckVel.y * 0.99 - upVec.y * 9.8 * dt;
          wreckVel.z = wreckVel.z * 0.99 - upVec.z * 9.8 * dt;
          wreckPos.x += wreckVel.x * dt;
          wreckPos.y += wreckVel.y * dt;
          wreckPos.z += wreckVel.z * dt;
          const wc = Cesium.Cartographic.fromCartesian(wreckPos);
          if (wc) {
            const wLat = Cesium.Math.toDegrees(wc.latitude);
            const wLon = Cesium.Math.toDegrees(wc.longitude);
            if (isValidLLA(wLat, wLon, wc.height)) {
              wreckAnchor.lla[0] = wLat;
              wreckAnchor.lla[1] = wLon;
              wreckAnchor.lla[2] = wc.height;
            }
          }
        }

        if (closeShakeAmp > 0) {
          const vp = document.querySelector('.geofs-viewport') || document.body;
          if (t < 0.45) {
            const amp = Math.max(0, closeShakeAmp * (1 - t / 0.45));
            vp.style.transform = `translate(${(Math.random() - 0.5) * amp}px,${(Math.random() - 0.5) * amp}px)`;
          } else if (!shakeCleared) {
            shakeCleared = true;
            vp.style.transform = '';
          }
        }

        if (t >= maxLife) {
          cleanupExplosion();
          return;
        }
        requestAnimationFrame(stepExplosion);
      }

      requestAnimationFrame(stepExplosion);
    }

  }
})();
