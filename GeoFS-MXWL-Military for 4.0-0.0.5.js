// ==UserScript==
// @name         GeoFS-MXWL-Military for 4.0
// @namespace    https://geo-fs.com/
// @version      0.0.5
// @description  Military addon. for better GeoFS military.....stuff (DCS-style HUD & HMCS)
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
    console.log('%c[Missile Addon v9.6 DCS Combat] Ready.', 'color:#6bff85;font-family:monospace');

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
      deployFlaresKey:   null,         // Disabled by default (X is used elsewhere; flares stay on MMB)
      unlockKey:         'y',          // Unlock current target (when Armed)
      loadoutToggleKey:  'i',          // Open/Close Loadout Panel anytime (ground or mid-flight)
      radarHideAllKey:   'u',          // Completely Hide/Show entire Radar box
      rwrToggleKey:      '\\',         // Hide/Show Threat Scope (\ key; keeps , and . rudder free)
      radarToggleKey:    'Backspace',  // Collapse/Expand Radar screen (HID/SHW)

      fireMissileMouse:  null,         // Disabled so LMB camera orbit/flying works uninterrupted
      fireGunsMouse:     null,         // Disabled so RMB camera zoom works uninterrupted
      deployFlaresMouse: 1,            // Middle Mouse Click (1) - Deploy countermeasure flares

      requireArmForGuns: true,         // Set false to fire guns even when Master Arm is off
      dragThresholdPx:   6,            // Max cursor move (px) if mouse firing is enabled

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

    // -- Missile definitions -----------------------------------------------
    const MISSILE_DEFS = [
      { name: 'AIM-9',   counter: 'flares', lod: lodUrls('AIM-9')   },
      { name: 'AIM-9C',  counter: 'chaff',  lod: lodUrls('AIM-9C')  },
      { name: 'AIM-120', counter: 'chaff',  lod: lodUrls('AIM-120') },
      { name: 'R-27EA',  counter: 'chaff',  lod: lodUrls('R-27EA')  },
      { name: 'R-27R',   counter: 'chaff',  lod: lodUrls('R-27R')   },
      { name: 'R-27T',   counter: 'flares', lod: lodUrls('R-27T')   },
      { name: 'R-33',    counter: 'chaff',  lod: lodUrls('R-33')    },
      { name: 'R-73',    counter: 'flares', lod: lodUrls('R-73')    },
      { name: 'R-77',    counter: 'chaff',  lod: lodUrls('R-77')    },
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
    let armed             = false;
    let weaponMode        = 'missile'; // 'missile' | 'gun' (toggled via Shift+Q)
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
    const activeFlights   = []; // in-flight missiles for HUD TOF readout
    const tgtKinematics   = {}; // 3D ECEF velocity tracker per target ID for EEGS pipper
    const gunTargetHits   = {}; // 20mm air-to-air hit accumulation per target ID
    let lastGunHitFlashTs = 0;  // HUD X hit flash timestamp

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

    function toggleWeaponMode() {
      weaponMode = weaponMode === 'gun' ? 'missile' : 'gun';
      activeMissile = getNextMissile();
      if (typeof updateIrGrowl === 'function') updateIrGrowl();
      const modeMsg = weaponMode === 'gun'
        ? 'MODE: 20MM GUN (EEGS)'
        : `MODE: MISSILE (${activeMissile ? activeMissile.name : 'NONE'})`;
      showNotif(modeMsg, '#6bff85', 'weapon_mode');
      if (armed && typeof renderDcsHud === 'function') renderDcsHud(performance.now());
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

    // Independent 3D aircraft-nose locking: acquires targets in front of the jet nose even if pilot looks sideways
    function findClosestToNose(np) {
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation) return null;
      const myLLA = ac.llaLocation;
      if (!isValidLLA(myLLA[0], myLLA[1], myLLA[2])) return null;
      const has3DNose = Boolean(getAircraftForwardECEF());

      let best = null;
      let bestMetric = has3DNose ? NOSE_ACQ_DEG : LOCK_PX;

      getAllTargets().forEach(t => {
        const distM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
        if (distM > RANGE_M) return;

        if (has3DNose) {
          const ang = getTargetNoseAngleDeg(t.lla);
          if (ang <= NOSE_ACQ_DEG && ang < bestMetric) {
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

    // -- Missile smoke -----------------------------------------------------
    function fireMissileSmoke(startLLA, target, onImpact) {
      if (!startLLA || !isValidLLA(startLLA[0], startLLA[1], startLLA[2])) return;
      const anchor = { lla: [startLLA[0], startLLA[1], startLLA[2], 0, 0, 0] };
      let speed    = 1500;
      const MAX_SPEED = MISSILE_SPEED;
      const ACCEL     = 250;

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
      const initTarget = getLivePosition(target.id);
      let lastKnownTarget = initTarget
        ? { lat: initTarget.lat, lon: initTarget.lon, altMeters: initTarget.altMeters }
        : { lat: curLat, lon: curLon, altMeters: curAlt };

      let lastPos  = Cesium.Cartesian3.fromDegrees(curLon, curLat, curAlt);
      let lastQuat = Cesium.Quaternion.IDENTITY.clone();

      const flightTracker = { targetId: target.id, remainingSec: 0 };
      activeFlights.push(flightTracker);

      let missileEntity = null;
      try {
        missileEntity = viewer.entities.add({
          position: new Cesium.CallbackProperty(() => {
            if (isValidLLA(curLat, curLon, curAlt)) {
              const p = Cesium.Cartesian3.fromDegrees(curLon, curLat, curAlt);
              if (isFiniteVec3(p)) lastPos = p;
            }
            return lastPos;
          }, false),
          orientation: new Cesium.CallbackProperty(() => {
            try {
              const live = getLivePosition(target.id);
              if (live) lastKnownTarget = live;
              const tLat = lastKnownTarget.lat;
              const tLon = lastKnownTarget.lon;
              const tAlt = lastKnownTarget.altMeters;
              if (!isValidLLA(curLat, curLon, curAlt) || !isValidLLA(tLat, tLon, tAlt)) return lastQuat;

              const from = Cesium.Cartesian3.fromDegrees(curLon, curLat, curAlt);
              const to   = Cesium.Cartesian3.fromDegrees(tLon, tLat, tAlt);
              if (!isFiniteVec3(from) || !isFiniteVec3(to)) return lastQuat;

              const diff = Cesium.Cartesian3.subtract(to, from, new Cesium.Cartesian3());
              const diffMag = Cesium.Cartesian3.magnitude(diff);
              if (!Number.isFinite(diffMag) || diffMag < 1e-2) return lastQuat;

              const dir = new Cesium.Cartesian3(diff.x / diffMag, diff.y / diffMag, diff.z / diffMag);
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
                const angle = Math.acos(dot);
                q = Cesium.Quaternion.fromAxisAngle(axis, angle);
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

      const TICK_MS = 50;
      let finished  = false;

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

      const moveInterval = setInterval(() => {
        if (finished) return;
        speed = Math.min(MAX_SPEED, speed + ACCEL * (TICK_MS / 1000));
        const stepM = speed * (TICK_MS / 1000);
        const live  = getLivePosition(target.id);
        if (live) lastKnownTarget = live;
        const tLat  = lastKnownTarget.lat;
        const tLon  = lastKnownTarget.lon;
        const tAlt  = lastKnownTarget.altMeters;
        const dist2D = haversineM(curLat, curLon, tLat, tLon);
        const dist3D = Math.hypot(dist2D, tAlt - curAlt);
        if (!Number.isFinite(dist3D)) {
          finished = true;
          clearInterval(moveInterval);
          removeTracker();
          cleanupEntityAndEmitter();
          return;
        }
        flightTracker.remainingSec = Math.max(0, Math.ceil(dist3D / Math.max(speed, 1)));

        if (dist3D < stepM * 2) {
          finished = true;
          clearInterval(moveInterval);
          removeTracker();
          cleanupEntityAndEmitter();
          onImpact(lastKnownTarget);
          return;
        }
        const ratio = Math.min(1, stepM / Math.max(dist3D, 1));
        const nextLat = curLat + (tLat - curLat) * ratio;
        const nextLon = curLon + (tLon - curLon) * ratio;
        const nextAlt = curAlt + (tAlt - curAlt) * ratio;
        if (isValidLLA(nextLat, nextLon, nextAlt)) {
          curLat = nextLat; curLon = nextLon; curAlt = nextAlt;
          anchor.lla[0] = curLat; anchor.lla[1] = curLon; anchor.lla[2] = curAlt;
        }
      }, TICK_MS);

      setTimeout(() => {
        if (!finished) {
          finished = true; clearInterval(moveInterval);
          removeTracker();
          cleanupEntityAndEmitter();
        }
      }, 60000);
    }

    // -- UI: DCS World F-16C / HMCS Full-Viewport Vector HUD Canvas --------
    const dcsHudCanvas = document.createElement('canvas');
    Object.assign(dcsHudCanvas.style, {
      position: 'fixed', top: '0', left: '0',
      width: '100vw', height: '100vh',
      pointerEvents: 'none', display: 'none',
      zIndex: '18',
    });
    document.body.appendChild(dcsHudCanvas);
    const hctx = dcsHudCanvas.getContext('2d');

    const HUD_GREEN = '#6bff85';
    const HUD_BRIGHT = '#8dff9f';
    const HUD_DIM   = 'rgba(107, 255, 133, 0.65)';
    const HUD_AMBER = '#ffcc44';
    const HUD_SHOOT = '#7dff96';

    function drawHudText(text, x, y, align = 'left', size = 12, color = HUD_GREEN, bold = false) {
      hctx.save();
      hctx.font = `${bold ? '600 ' : '500 '}${size}px "Consolas", "Lucida Console", ui-monospace, monospace`;
      hctx.textAlign = align;
      hctx.textBaseline = 'middle';
      // Crisp luminous DCS phosphor glow without heavy dark sticker outlines
      hctx.shadowColor = 'rgba(40, 255, 95, 0.52)';
      hctx.shadowBlur = 4;
      hctx.fillStyle = color;
      hctx.fillText(text, x, y);
      hctx.restore();
    }

    function drawHudBoxedText(text, x, y, boxW, boxH, align = 'center', size = 13, color = HUD_BRIGHT) {
      hctx.save();
      const bx = align === 'left' ? x : align === 'right' ? x - boxW : x - boxW / 2;
      const by = y - boxH / 2;
      // Clear any underlying tape ticks inside the box while staying transparent over 3D sky
      hctx.clearRect(bx - 1, by - 1, boxW + 2, boxH + 2);
      hctx.strokeStyle = color;
      hctx.lineWidth = 1.4;
      hctx.shadowColor = 'rgba(40, 255, 95, 0.5)';
      hctx.shadowBlur = 4;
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
      const topY = nose.y + 18 * hudScale;
      const lenY = 148 * hudScale;
      const turnCurve = -Math.sin(rollRad) * Math.max(0, Math.min(8, gLoad - 1)) * 7.5 * hudScale
                        + smoothedDriftDeg * 1.4 * hudScale;

      hctx.save();
      hctx.globalAlpha = hasLeadPipper ? 0.36 : 0.85;
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.5;

      [-1, 1].forEach(side => {
        hctx.beginPath();
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          // Close target (t=0, ~300m) is wider wingspan; far target (t=1, ~900m) tapers narrower
          const halfSpan = (34 - 23 * t) * hudScale;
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
        const halfSpan = (34 - 23 * t) * hudScale;
        const cx = nose.x + turnCurve * t * t;
        const y = topY + lenY * t;
        hctx.beginPath();
        hctx.moveTo(cx - halfSpan - 5, y); hctx.lineTo(cx - halfSpan, y);
        hctx.moveTo(cx + halfSpan, y);     hctx.lineTo(cx + halfSpan + 5, y);
        hctx.stroke();
      });
      hctx.restore();
    }

    function drawEegsLeadPipper(pip, nose, distM, nowMs) {
      if (!pip) return;
      const inRange = distM <= 1150;
      const col = inRange ? HUD_BRIGHT : HUD_GREEN;
      const r = 15;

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

    function renderDcsHud(nowMs) {
      if (!armed) return;
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation) return;

      const W = window.innerWidth;
      const H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (dcsHudCanvas.width !== Math.round(W * dpr) || dcsHudCanvas.height !== Math.round(H * dpr)) {
        dcsHudCanvas.width = Math.round(W * dpr);
        dcsHudCanvas.height = Math.round(H * dpr);
      }
      hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hctx.clearRect(0, 0, W, H);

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

      // Compute exact aerospace Pitch (+ nose up) & Roll (+ right wing down) from worldRotation ENU axes
      let pitchDeg = (ac.htr && ac.htr[1]) ?? vals.pitch ?? 0;
      let rollRad  = -(((ac.htr && ac.htr[2]) ?? vals.roll ?? 0) * Math.PI) / 180;
      let fVecENU  = null;
      let rVecENU  = null;
      if (ac.object3d && ac.object3d.worldRotation) {
        const wr = ac.object3d.worldRotation;
        rVecENU = wr[0]; // Aircraft Right in ENU (East, North, Up)
        fVecENU = wr[1]; // Aircraft Forward in ENU
        const uVecENU = wr[2]; // Aircraft Roof-Up in ENU
        pitchDeg = (Math.asin(Math.max(-1, Math.min(1, fVecENU[2]))) * 180) / Math.PI;
        rollRad  = Math.atan2(-rVecENU[2], uVecENU[2]);
      }

      // Compute true ground velocity vector for FPM climb/dive & drift/slip angle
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

      const cockpitMode = isCockpitCamera();
      const spNose = getNoseScreenPos();
      const hudGlassInView = !cockpitMode || (
        spNose &&
        spNose.x >= -220 && spNose.x <= W + 220 &&
        spNose.y >= -220 && spNose.y <= H + 220
      );

      const nowEpochMs = Date.now();
      const m = activeMissile || getNextMissile();
      const cd = lastFireTime > 0 ? Math.max(0, Math.ceil((lastFireTime + FIRE_COOLDOWN - nowEpochMs) / 1000)) : 0;
      const targets = getAllTargets();
      const myLLA = ac.llaLocation;

      // Off-boresight cockpit view (pilot turned head sideways/rear): hide front HUD glass, show minimal JHMCS target cues only
      if (!hudGlassInView) {
        hctx.save();
        hctx.shadowColor = 'rgba(45, 255, 100, 0.45)';
        hctx.shadowBlur = 4;
        if (!lockedPlayer) {
          targets.forEach(t => {
            const dM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
            if (dM > RANGE_M) return;
            const sp = getScreenPosFromLLA(t.lla);
            if (!isOnScreen(sp)) return;
            hctx.strokeStyle = HUD_DIM;
            hctx.lineWidth = 1.1;
            hctx.beginPath();
            hctx.moveTo(sp.x, sp.y - 8);
            hctx.lineTo(sp.x + 8, sp.y);
            hctx.lineTo(sp.x, sp.y + 8);
            hctx.lineTo(sp.x - 8, sp.y);
            hctx.closePath();
            hctx.stroke();
            drawHudText((dM / 1852).toFixed(1), sp.x, sp.y + 15, 'center', 9, HUD_DIM);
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
              smoothedClosureKt = Math.round(kias * 0.8 + 150);
            }
            const canShoot = weaponMode === 'missile' && distM <= RANGE_M && cd === 0 && Boolean(m);
            if (weaponMode === 'gun') {
              const acFwdOff = getAircraftForwardECEF();
              const myOrigOff = acFwdOff && acFwdOff.origin;
              const ownSpdOff = Math.max(0, ac.trueSpeed || ac.groundSpeed || 0);
              const gunPipOff = distM <= 4500
                ? computeGunLeadPoint(lockedPlayer.id, tLLA, myOrigOff, acFwdOff, ownSpdOff, nowMs)
                : null;
              if (gunPipOff && isOnScreen(gunPipOff)) {
                drawEegsLeadPipper(gunPipOff, { x: W * 0.5, y: H * 0.44 }, distM, nowMs);
              }
            }
            if (isOnScreen(lsp)) {
              const boxHalf = 14;
              hctx.strokeStyle = HUD_GREEN;
              hctx.lineWidth = 1.8;
              hctx.strokeRect(lsp.x - boxHalf, lsp.y - boxHalf, boxHalf * 2, boxHalf * 2);
              if (canShoot && Math.sin(nowMs / 140) > -0.3) {
                hctx.beginPath();
                hctx.moveTo(lsp.x, lsp.y - 7);
                hctx.lineTo(lsp.x + 7, lsp.y);
                hctx.lineTo(lsp.x, lsp.y + 7);
                hctx.lineTo(lsp.x - 7, lsp.y);
                hctx.closePath();
                hctx.stroke();
              }
              drawHudText(
                `${distNM.toFixed(1)} | ${lockedPlayer.callsign}`,
                lsp.x,
                lsp.y + boxHalf + 11,
                'center',
                11,
                HUD_GREEN,
                true
              );
              if (canShoot && Math.sin(nowMs / 150) > 0) {
                drawHudText('SHOOT', lsp.x, lsp.y - boxHalf - 12, 'center', 11, HUD_SHOOT, true);
              }
            }
          }
        }
        if (nowMs - lastGunHitFlashTs < 260) {
          drawHudText('X HIT X', W * 0.5, H * 0.44, 'center', 13, HUD_AMBER, true);
        }
        hctx.restore();
        return;
      }

      // Collimated HUD glass center: in cockpit mode anchor rigidly to 3D nose / front HUD combiner glass
      const hudScale = cockpitMode ? 0.85 : 1.0;
      const hudCX = cockpitMode ? spNose.x : W * 0.5;
      const hudCY = cockpitMode ? spNose.y : H * 0.44;
      const halfW = Math.min(225, W * 0.19) * hudScale;
      const tapeH = 196 * hudScale;

      hctx.save();
      hctx.lineCap = 'round';
      hctx.lineJoin = 'round';
      hctx.shadowColor = 'rgba(45, 255, 100, 0.45)';
      hctx.shadowBlur = 4;

      // -- 1. PITCH LADDER, 0 deg HORIZON LINE & FLIGHT PATH MARKER -------------
      hctx.save();
      hctx.beginPath();
      hctx.rect(hudCX - halfW + 24 * hudScale, hudCY - 122 * hudScale, (halfW - 24 * hudScale) * 2, 232 * hudScale);
      hctx.clip();

      const pxPerDeg = 5.4 * hudScale;

      // Transform order: anchor to HUD center -> counter-rotate (-rollRad) -> translate vertically along rotated pitch axis (+pitchDeg * pxPerDeg)
      hctx.save();
      hctx.translate(hudCX, hudCY);
      hctx.rotate(-rollRad);
      hctx.translate(0, pitchDeg * pxPerDeg);

      const minStep = Math.floor((pitchDeg - 40) / 5) * 5;
      const maxStep = Math.ceil((pitchDeg + 40) / 5) * 5;
      for (let deg = minStep; deg <= maxStep; deg += 5) {
        if (deg > 90 || deg < -90) continue;
        // Negative deg is ABOVE 0 deg in canvas coords (-y); Positive pitch deg shifts ladder DOWN (+y)
        const y = -deg * pxPerDeg;
        if (deg === 0) {
          // 0 deg Horizon Line: distinctly widest line with center boresight gap & outer end ticks
          const hLim = 162 * hudScale;
          const hGap = 22 * hudScale;
          hctx.setLineDash([]);
          hctx.strokeStyle = HUD_BRIGHT;
          hctx.lineWidth = 2.0;
          hctx.beginPath();
          hctx.moveTo(-hLim, y + 7);
          hctx.lineTo(-hLim, y);
          hctx.lineTo(-hGap, y);
          hctx.moveTo(hGap, y);
          hctx.lineTo(hLim, y);
          hctx.lineTo(hLim, y + 7);
          hctx.stroke();
        } else {
          const isDive = deg < 0;
          const barW = 54 * hudScale;
          const gap = 22 * hudScale;
          // Positive climb bars: solid lines with downward-pointing tips (+7)
          // Negative dive bars: dashed lines with upward-pointing tips (-7)
          const tip = isDive ? -7 : 7;
          hctx.strokeStyle = HUD_GREEN;
          hctx.lineWidth = 1.25;
          hctx.setLineDash(isDive ? [5, 4] : []);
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
          drawHudText(lbl, -barW - 6, y, 'right', 10, HUD_GREEN);
          drawHudText(lbl, barW + 6, y, 'left', 10, HUD_GREEN);
        }
      }

      // Flight Path Marker / Velocity Vector (-o-) in the same horizon-stabilized frame:
      // On 0 deg line when level (gamma=0), above 0 deg when climbing, below 0 deg when descending, shifted by drift angle
      const fpAngleDeg = groundSpdMps > 10
        ? (Math.atan2(vsMps, groundSpdMps) * 180) / Math.PI
        : pitchDeg;
      const fpmRelY = Math.max(-105 * hudScale, Math.min(105 * hudScale, (pitchDeg - fpAngleDeg) * pxPerDeg));
      const fpmX = Math.max(-95 * hudScale, Math.min(95 * hudScale, smoothedDriftDeg * pxPerDeg));
      const fpmY = -pitchDeg * pxPerDeg + fpmRelY;
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.5;
      hctx.beginPath();
      hctx.arc(fpmX, fpmY, 5.5, 0, Math.PI * 2);
      hctx.moveTo(fpmX - 15, fpmY); hctx.lineTo(fpmX - 5.5, fpmY);
      hctx.moveTo(fpmX + 5.5, fpmY); hctx.lineTo(fpmX + 15, fpmY);
      hctx.moveTo(fpmX, fpmY - 5.5); hctx.lineTo(fpmX, fpmY - 13);
      hctx.stroke();

      hctx.restore();

      // Fixed Aircraft Boresight / Waterline Datum (-v-) at exact HUD center
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.5;
      hctx.beginPath();
      hctx.moveTo(hudCX - 14, hudCY);
      hctx.lineTo(hudCX - 5, hudCY);
      hctx.lineTo(hudCX, hudCY + 5);
      hctx.lineTo(hudCX + 5, hudCY);
      hctx.lineTo(hudCX + 14, hudCY);
      hctx.stroke();

      hctx.restore();

      // -- 2. AIRSPEED TAPE & DATA BLOCK (Left) ----------------------------
      const spdX = hudCX - halfW;
      hctx.save();
      hctx.beginPath();
      hctx.rect(spdX - 65, hudCY - tapeH / 2, 70, tapeH);
      hctx.clip();

      const pxPerKt = 2.6 * hudScale;
      const minKt = Math.floor((kias - 60) / 10) * 10;
      const maxKt = Math.ceil((kias + 60) / 10) * 10;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.2;

      for (let kt = minKt; kt <= maxKt; kt += 10) {
        if (kt < 0) continue;
        const y = hudCY - (kt - kias) * pxPerKt;
        const isMajor = kt % 50 === 0 || kt % 20 === 0;
        hctx.beginPath();
        hctx.moveTo(spdX, y);
        hctx.lineTo(spdX - (isMajor ? 10 : 5), y);
        hctx.stroke();
        if (kt % 50 === 0 && Math.abs(y - hudCY) > 15) {
          drawHudText(String(kt), spdX - 14, y, 'right', 10);
        }
      }
      // Vertical spine
      hctx.beginPath();
      hctx.moveTo(spdX, hudCY - tapeH / 2);
      hctx.lineTo(spdX, hudCY + tapeH / 2);
      hctx.stroke();
      hctx.restore();

      // Airspeed Box & pointer
      drawHudBoxedText(String(Math.round(kias)).padStart(3, ' '), spdX - 10, hudCY, 48, 22, 'right', 13);
      drawHudText('C', spdX + 7, hudCY, 'left', 10);

      // G-Load above airspeed tape (matching DCS F-16 layout)
      drawHudText(gLoad.toFixed(1), spdX - 12, hudCY - tapeH / 2 - 14, 'right', 12, HUD_BRIGHT, true);

      // Master Arm, Mach & Active Weapon Mode stack below airspeed tape
      const leftBlockX = spdX - 8;
      const leftBlockY = hudCY + tapeH / 2 + 16;

      drawHudText(
        weaponMode === 'missile' && cd > 0 ? `WAIT ${cd}S` : 'ARM',
        leftBlockX,
        leftBlockY,
        'right',
        12,
        weaponMode === 'missile' && cd > 0 ? HUD_AMBER : HUD_BRIGHT,
        true
      );
      drawHudText(mach.toFixed(2), leftBlockX, leftBlockY + 17, 'right', 12);
      if (weaponMode === 'gun') {
        drawHudText('20MM GUN', leftBlockX, leftBlockY + 34, 'right', 12, HUD_BRIGHT, true);
        drawHudText('EEGS MODE', leftBlockX, leftBlockY + 50, 'right', 10, HUD_DIM);
      } else {
        drawHudText(
          m ? `${m.count} ${m.name}` : '0 NONE',
          leftBlockX,
          leftBlockY + 34,
          'right',
          12,
          m ? HUD_BRIGHT : HUD_AMBER,
          true
        );
        drawHudText(
          m ? m.counter.toUpperCase() : 'MSL MODE',
          leftBlockX,
          leftBlockY + 50,
          'right',
          10,
          HUD_DIM
        );
        if (loadout.length > 1) {
          const rackStr = loadout
            .map((s, idx) => (idx === activeSlotIdx ? `[${s.name}:${s.count}]` : `${s.name}:${s.count}`))
            .join(' ');
          drawHudText(rackStr, leftBlockX, leftBlockY + 66, 'right', 10, HUD_DIM);
        }
      }

      // -- 3. ALTITUDE TAPE & DATA BLOCK (Right) ---------------------------
      const altX = hudCX + halfW;
      hctx.save();
      hctx.beginPath();
      hctx.rect(altX - 5, hudCY - tapeH / 2, 75, tapeH);
      hctx.clip();

      const pxPerFt = 0.16 * hudScale;
      const minAlt = Math.floor((altFt - 800) / 100) * 100;
      const maxAlt = Math.ceil((altFt + 800) / 100) * 100;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.2;

      for (let ft = minAlt; ft <= maxAlt; ft += 100) {
        const y = hudCY - (ft - altFt) * pxPerFt;
        const isMajor = ft % 500 === 0;
        hctx.beginPath();
        hctx.moveTo(altX, y);
        hctx.lineTo(altX + (isMajor ? 10 : 5), y);
        hctx.stroke();
        if (isMajor && Math.abs(y - hudCY) > 15) {
          drawHudText((ft / 1000).toFixed(1), altX + 14, y, 'left', 10);
        }
      }
      hctx.beginPath();
      hctx.moveTo(altX, hudCY - tapeH / 2);
      hctx.lineTo(altX, hudCY + tapeH / 2);
      hctx.stroke();
      hctx.restore();

      // Altitude Box
      drawHudBoxedText(String(Math.round(altFt)), altX + 10, hudCY, 56, 22, 'left', 13);

      // Radar Altimeter + Nearby Count below Altitude tape
      let nearby = 0;
      targets.forEach(t => {
        if (haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon) <= RANGE_M) nearby++;
      });

      const rightBlockX = altX + 10;
      const rightBlockY = hudCY + tapeH / 2 + 16;
      drawHudText(`R ${String(Math.round(aglFt)).padStart(5, ' ')}`, rightBlockX, rightBlockY, 'left', 12);
      drawHudText(
        `VS ${vsFpm >= 0 ? '+' : ''}${Math.round(vsFpm)}`,
        rightBlockX,
        rightBlockY + 17,
        'left',
        11,
        HUD_DIM
      );
      drawHudText(
        `TGT ${nearby} (<${RANGE_M / 1000}KM)`,
        rightBlockX,
        rightBlockY + 34,
        'left',
        10,
        nearby > 0 ? HUD_BRIGHT : HUD_DIM
      );

      // -- 4. HEADING TAPE & ROLL ARC (Bottom Center) ----------------------
      const hdgY = hudCY + 146 * hudScale;
      const hdgTapeW = 220 * hudScale;
      hctx.save();
      hctx.beginPath();
      hctx.rect(hudCX - hdgTapeW / 2, hdgY - 24, hdgTapeW, 38);
      hctx.clip();

      const pxPerHdgDeg = 4.2 * hudScale;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.2;
      for (let offset = -30; offset <= 30; offset++) {
        const tickDeg = Math.round(hdg) + offset;
        if (tickDeg % 5 !== 0) continue;
        const normDeg = ((tickDeg % 360) + 360) % 360;
        const x = hudCX + (tickDeg - hdg) * pxPerHdgDeg;
        const isMajor = normDeg % 10 === 0;
        hctx.beginPath();
        hctx.moveTo(x, hdgY - 12);
        hctx.lineTo(x, hdgY - (isMajor ? 20 : 16));
        hctx.stroke();
        if (isMajor && Math.abs(x - hudCX) > 25) {
          drawHudText(String(normDeg).padStart(3, '0'), x, hdgY - 2, 'center', 10);
        }
      }
      hctx.restore();

      // Boxed Current Heading
      drawHudBoxedText(String(Math.round(hdg) % 360).padStart(3, '0'), hudCX, hdgY - 2, 42, 20, 'center', 12);

      // Bank angle ticks arc cleanly below heading tape
      const arcCenterY = hdgY - 12;
      const arcR = 54 * hudScale;
      hctx.strokeStyle = HUD_GREEN;
      hctx.lineWidth = 1.15;
      [-45, -30, -20, -10, 0, 10, 20, 30, 45].forEach(deg => {
        const a = Math.PI / 2 + (deg * Math.PI) / 180;
        const rIn = deg === 0 || Math.abs(deg) === 30 ? arcR - 7 : arcR - 4;
        hctx.beginPath();
        hctx.moveTo(hudCX + Math.cos(a) * rIn, arcCenterY + Math.sin(a) * rIn);
        hctx.lineTo(hudCX + Math.cos(a) * arcR, arcCenterY + Math.sin(a) * arcR);
        hctx.stroke();
      });
      // Bank pointer dot
      const bankA = Math.PI / 2 - rollRad;
      const bx = hudCX + Math.cos(bankA) * (arcR - 10);
      const by = arcCenterY + Math.sin(bankA) * (arcR - 10);
      hctx.beginPath();
      hctx.arc(bx, by, 2.5, 0, Math.PI * 2);
      hctx.fillStyle = HUD_BRIGHT;
      hctx.fill();

      // -- 5. 3D NOSE GUN / BORESIGHT CROSS (+) ----------------------------
      const nose = cockpitMode ? spNose : (spNose || nosePos);
      hctx.strokeStyle = HUD_BRIGHT;
      hctx.lineWidth = 1.45;
      hctx.beginPath();
      hctx.moveTo(nose.x - 8, nose.y); hctx.lineTo(nose.x - 2, nose.y);
      hctx.moveTo(nose.x + 2, nose.y); hctx.lineTo(nose.x + 8, nose.y);
      hctx.moveTo(nose.x, nose.y - 8); hctx.lineTo(nose.x, nose.y - 2);
      hctx.moveTo(nose.x, nose.y + 2); hctx.lineTo(nose.x, nose.y + 8);
      hctx.stroke();

      // -- 6. WEAPON-MODE TARGETING & AIMING SYMBOLOGY (GUN vs MISSILE) ------
      const isGunMode = weaponMode === 'gun';

      if (!lockedPlayer) {
        // Subtle HMCS/HUD track diamonds on nearby on-screen targets before lock
        targets.forEach(t => {
          const dM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
          if (dM > RANGE_M) return;
          const sp = getScreenPosFromLLA(t.lla);
          if (!isOnScreen(sp)) return;
          const dNM = (dM / 1852).toFixed(1);
          hctx.save();
          hctx.strokeStyle = HUD_DIM;
          hctx.lineWidth = 1.1;
          hctx.beginPath();
          hctx.moveTo(sp.x, sp.y - 8);
          hctx.lineTo(sp.x + 8, sp.y);
          hctx.lineTo(sp.x, sp.y + 8);
          hctx.lineTo(sp.x - 8, sp.y);
          hctx.closePath();
          hctx.stroke();
          drawHudText(dNM, sp.x, sp.y + 15, 'center', 9, HUD_DIM);
          hctx.restore();
        });

        if (isGunMode) {
          // Gun Mode: show EEGS curved gun funnel ONLY
          drawEegsFunnel(nose, hudScale, rollRad, gLoad, smoothedDriftDeg, false);
        } else {
          // Missile Mode: show scanning ACM Seeker Circle ONLY (no gun funnel)
          const acmR = 44 * hudScale;
          const pulse = 0.65 + 0.35 * Math.sin(nowMs / 240);
          hctx.save();
          hctx.globalAlpha = pulse;
          hctx.strokeStyle = HUD_GREEN;
          hctx.lineWidth = 1.3;
          hctx.setLineDash([7, 5]);
          hctx.beginPath();
          hctx.arc(nose.x, nose.y, acmR, 0, Math.PI * 2);
          hctx.stroke();
          hctx.setLineDash([]);
          [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach(a => {
            hctx.beginPath();
            hctx.moveTo(nose.x + Math.cos(a) * acmR, nose.y + Math.sin(a) * acmR);
            hctx.lineTo(nose.x + Math.cos(a) * (acmR + 7), nose.y + Math.sin(a) * (acmR + 7));
            hctx.stroke();
          });
          hctx.restore();
        }
      } else {
        const tLLA = getLivePosition(lockedPlayer.id) || getPlayerLLA(lockedPlayer.marker, lockedPlayer.id);
        if (tLLA) {
          const distM  = haversineM(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon);
          const distNM = distM / 1852;
          const lsp    = getScreenPosFromLLA(tLLA);

          // Closure rate (kt)
          if (lastLockDistM !== null && nowMs - lastLockSampleTs >= 120) {
            const dtS = (nowMs - lastLockSampleTs) / 1000;
            const rawKt = ((lastLockDistM - distM) / Math.max(dtS, 0.05)) * 1.94384;
            smoothedClosureKt = smoothedClosureKt * 0.75 + rawKt * 0.25;
            lastLockDistM = distM;
            lastLockSampleTs = nowMs;
          } else if (lastLockDistM === null) {
            lastLockDistM = distM;
            lastLockSampleTs = nowMs;
            smoothedClosureKt = Math.round(kias * 0.8 + 150);
          }

          if (isGunMode) {
            // GUN MODE: EEGS curved funnel + Level V Lead-Computing Pipper + clean Target Designator Box
            const acFwd = getAircraftForwardECEF();
            const gunPip = (distM <= 4500 && acFwd)
              ? computeGunLeadPoint(lockedPlayer.id, tLLA, acFwd.origin, acFwd, Math.max(0, ac.trueSpeed || ac.groundSpeed || 0), nowMs)
              : null;
            drawEegsFunnel(nose, hudScale, rollRad, gLoad, smoothedDriftDeg, Boolean(gunPip));
            if (gunPip && isOnScreen(gunPip)) {
              drawEegsLeadPipper(gunPip, nose, distM, nowMs);
            }

            if (lsp) {
              const boxHalf = 14;
              hctx.save();
              hctx.strokeStyle = distM <= 1150 ? HUD_BRIGHT : HUD_GREEN;
              hctx.lineWidth = 1.6;
              hctx.strokeRect(lsp.x - boxHalf, lsp.y - boxHalf, boxHalf * 2, boxHalf * 2);
              hctx.restore();

              const rngTag = distM < 1852 ? `${Math.round(distM)}M` : `${distNM.toFixed(1)}NM`;
              drawHudText(
                `${rngTag} | ${lockedPlayer.callsign}`,
                lsp.x,
                lsp.y + boxHalf + 11,
                'center',
                11,
                HUD_GREEN,
                true
              );
            }

            // Compact Gun Envelope closure/range block on right (no missile DLZ clutter)
            const gunInfoX = altX + 68 * hudScale;
            const gunInfoY = hudCY - 38 * hudScale;
            const tBrg = Math.round(calcBearingDeg(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon));
            drawHudText('GUN TGT', gunInfoX, gunInfoY, 'left', 10, HUD_DIM);
            drawHudText(
              distM < 1852 ? `${Math.round(distM)}M` : `${distNM.toFixed(1)}NM`,
              gunInfoX,
              gunInfoY + 15,
              'left',
              11,
              distM <= 1150 ? HUD_SHOOT : HUD_GREEN,
              true
            );
            drawHudText(
              `CLS ${smoothedClosureKt >= 0 ? '+' : ''}${Math.round(smoothedClosureKt)}`,
              gunInfoX,
              gunInfoY + 30,
              'left',
              10
            );
            drawHudText(`${String(tBrg).padStart(3, '0')}\u00B0`, gunInfoX, gunInfoY + 45, 'left', 10, HUD_DIM);
          } else {
            // MISSILE MODE: ASE Seeker Circle, Steering Dot, TLL, Shoot Box & DLZ (no EEGS funnel/pipper)
            const inRange = distM <= RANGE_M;
            const canShoot = inRange && cd === 0 && Boolean(m);

            const aseR = 66 * hudScale;
            hctx.strokeStyle = HUD_GREEN;
            hctx.lineWidth = 1.4;
            hctx.beginPath();
            hctx.arc(nose.x, nose.y, aseR, 0, Math.PI * 2);
            hctx.stroke();

            drawHudText(
              distNM < 10 ? distNM.toFixed(1) : String(Math.round(distNM)),
              nose.x,
              nose.y - 22 * hudScale,
              'center',
              12,
              HUD_GREEN,
              true
            );

            if (lsp) {
              const dx = lsp.x - nose.x;
              const dy = lsp.y - nose.y;
              const sDist = Math.hypot(dx, dy) || 1;
              const ux = dx / sDist;
              const uy = dy / sDist;

              // Steering Cue Dot inside ASE circle
              const steerDist = Math.min(aseR - 10, sDist * 0.45);
              const sx = nose.x + ux * steerDist;
              const sy = nose.y + uy * steerDist;
              hctx.beginPath();
              hctx.arc(sx, sy, 4, 0, Math.PI * 2);
              hctx.fillStyle = HUD_GREEN;
              hctx.fill();

              // Small diamond on ASE rim pointing toward target
              const rx = nose.x + ux * aseR;
              const ry = nose.y + uy * aseR;
              hctx.save();
              hctx.translate(rx, ry);
              hctx.rotate(Math.atan2(uy, ux));
              hctx.beginPath();
              hctx.moveTo(5, 0); hctx.lineTo(0, 4); hctx.lineTo(-5, 0); hctx.lineTo(0, -4); hctx.closePath();
              hctx.strokeStyle = HUD_GREEN;
              hctx.stroke();
              hctx.restore();

              // Target Locator Line (TLL) if outside ASE circle
              if (sDist > aseR + 18) {
                hctx.save();
                hctx.strokeStyle = HUD_DIM;
                hctx.lineWidth = 1;
                hctx.setLineDash([4, 4]);
                hctx.beginPath();
                hctx.moveTo(nose.x + ux * (aseR + 6), nose.y + uy * (aseR + 6));
                hctx.lineTo(lsp.x - ux * 18, lsp.y - uy * 18);
                hctx.stroke();
                hctx.restore();
              }

              // Target Designator (TD) Box directly on target 3D screen position
              const boxHalf = 14;
              hctx.save();
              hctx.strokeStyle = HUD_GREEN;
              hctx.lineWidth = 1.8;
              hctx.strokeRect(lsp.x - boxHalf, lsp.y - boxHalf, boxHalf * 2, boxHalf * 2);

              if (canShoot && Math.sin(nowMs / 140) > -0.3) {
                hctx.beginPath();
                hctx.moveTo(lsp.x, lsp.y - 7);
                hctx.lineTo(lsp.x + 7, lsp.y);
                hctx.lineTo(lsp.x, lsp.y + 7);
                hctx.lineTo(lsp.x - 7, lsp.y);
                hctx.closePath();
                hctx.stroke();
              }
              hctx.restore();

              drawHudText(
                `${distNM.toFixed(1)} | ${lockedPlayer.callsign}`,
                lsp.x,
                lsp.y + boxHalf + 11,
                'center',
                11,
                HUD_GREEN,
                true
              );
            }

            // Dynamic Launch Zone (DLZ) bracket to the right of Altitude tape
            const dlzX = altX + 68 * hudScale;
            const dlzTop = hudCY - 78 * hudScale;
            const dlzH = 145 * hudScale;
            const maxNM = RANGE_M / 1852;
            const rMaxY = dlzTop + 10;
            const rNeY  = dlzTop + dlzH * 0.42;
            const rMinY = dlzTop + dlzH * 0.88;
            const frac  = Math.max(0, Math.min(1, distNM / maxNM));
            const tgtY  = dlzTop + dlzH - frac * (dlzH - 10);

            hctx.strokeStyle = HUD_GREEN;
            hctx.lineWidth = 1.4;
            hctx.beginPath();
            hctx.moveTo(dlzX, dlzTop); hctx.lineTo(dlzX, dlzTop + dlzH);
            hctx.moveTo(dlzX - 8, rMaxY); hctx.lineTo(dlzX, rMaxY);
            hctx.moveTo(dlzX - 8, rMinY); hctx.lineTo(dlzX, rMinY);
            hctx.stroke();
            hctx.strokeRect(dlzX - 8, rNeY, 8, rMinY - rNeY);

            hctx.beginPath();
            hctx.moveTo(dlzX + 2, tgtY);
            hctx.lineTo(dlzX + 10, tgtY - 5);
            hctx.lineTo(dlzX + 10, tgtY + 5);
            hctx.closePath();
            hctx.fillStyle = HUD_GREEN;
            hctx.fill();

            const ttiSec = Math.max(1, Math.round(distM / MISSILE_SPEED));
            const activeFlight = activeFlights[activeFlights.length - 1];
            const ttiLabel = activeFlight ? `F${String(activeFlight.remainingSec).padStart(2, '0')}` : `T${ttiSec}`;
            const tBrg = Math.round(calcBearingDeg(myLLA[0], myLLA[1], tLLA.lat, tLLA.lon));

            drawHudText(`${distNM.toFixed(1)}`, dlzX + 14, tgtY, 'left', 11, HUD_GREEN, true);
            drawHudText(`${smoothedClosureKt >= 0 ? '+' : ''}${Math.round(smoothedClosureKt)}`, dlzX, dlzTop - 12, 'left', 10);
            drawHudText(ttiLabel, dlzX, dlzTop + dlzH + 14, 'left', 11, HUD_GREEN, true);
            drawHudText(`${String(tBrg).padStart(3, '0')}\u00B0`, dlzX, dlzTop + dlzH + 29, 'left', 10, HUD_DIM);

            if (canShoot && Math.sin(nowMs / 150) > 0) {
              drawHudText('SHOOT', nose.x, nose.y + aseR + 18, 'center', 13, HUD_SHOOT, true);
            }
          }
        } else if (isGunMode) {
          drawEegsFunnel(nose, hudScale, rollRad, gLoad, smoothedDriftDeg, false);
        }
      }

      // 20mm Hit Confirmation Flash on Gun Cross
      if (nowMs - lastGunHitFlashTs < 260) {
        hctx.save();
        hctx.strokeStyle = HUD_AMBER;
        hctx.lineWidth = 2;
        hctx.beginPath();
        hctx.moveTo(nose.x - 11, nose.y - 11); hctx.lineTo(nose.x - 4, nose.y - 4);
        hctx.moveTo(nose.x + 11, nose.y - 11); hctx.lineTo(nose.x + 4, nose.y - 4);
        hctx.moveTo(nose.x - 11, nose.y + 11); hctx.lineTo(nose.x - 4, nose.y + 4);
        hctx.moveTo(nose.x + 11, nose.y + 11); hctx.lineTo(nose.x + 4, nose.y + 4);
        hctx.stroke();
        drawHudText('HIT', nose.x + 16, nose.y - 10, 'left', 10, HUD_AMBER, true);
        hctx.restore();
      }

      // Cockpit Safety Warnings ("PULL UP" / "OVER G" on HUD + Betty Voice)
      if (ac.airborne && aglFt > 25 && aglFt < 600 && vsFpm < -1400) {
        if (Math.sin(nowMs / 110) > -0.2) {
          drawHudText('PULL UP', hudCX, hudCY - 52 * hudScale, 'center', 15, '#ff5555', true);
        }
        speakBetty('Pull up', 4200);
      } else if (Math.abs(gLoad) >= 7.8) {
        if (Math.sin(nowMs / 110) > -0.2) {
          drawHudText('OVER G', hudCX, hudCY - 52 * hudScale, 'center', 14, HUD_AMBER, true);
        }
        speakBetty('Over G', 4200);
      }

      // Subtle single-line keyhint tucked cleanly below the roll scale arc
      drawHudText(
        buildControlsHint(true),
        hudCX,
        hdgY + 62 * hudScale,
        'center',
        10,
        HUD_DIM
      );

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

      html += `<div style="display:flex;gap:6px;margin-bottom:8px">`;
      if (draftLoadout.length < maxT) {
        html += `<button id="ls-add" style="background:#001a00;border:1px solid #33ff66;color:#33ff66;font-size:10px;padding:3px 10px;cursor:pointer">+ ADD TYPE</button>`;
      }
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
    function lockOn(player, viaRadar = false) {
      lockedPlayer = player;
      lockedViaRadar = viaRadar;
      lastLockDistM = null;
      lastLockSampleTs = 0;
      smoothedClosureKt = 0;
      updateIrGrowl();
    }

    function unlock() {
      lockedPlayer = null;
      lockedViaRadar = false;
      lastLockDistM = null;
      lastLockSampleTs = 0;
      smoothedClosureKt = 0;
      updateIrGrowl();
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
      showNotif(`FOX ${missile.counter === 'flares' ? '2' : '3'} - ${missile.name}`, '#33ff66', 'fox_fire');

      const myLLA = [...geofs.aircraft.instance.llaLocation];
      fireMissileSmoke(myLLA, target, (lastTargetLLA) => {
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
      });
    }

    let leftDownState = null;
    let gunsKeyHeld   = false;
    let gunsMouseHeld = false;

    // -- Toggle arm --------------------------------------------------------
    function toggleArm() {
      armed = !armed;
      if (armed) {
        activeMissile = getNextMissile();
        dcsHudCanvas.style.display = 'block';
        unlock();
        startScan();
        updateIrGrowl();
        showNotif(`MASTER ARM - ${activeMissile ? activeMissile.name : 'NO MISSILES'}`, '#33ff66', 'master_arm');
      } else {
        dcsHudCanvas.style.display = 'none';
        hctx.clearRect(0, 0, dcsHudCanvas.width, dcsHudCanvas.height);
        stopScan();
        stopIrGrowl();
        unlock();
        activeMissile = null;
        if (CONTROLS.requireArmForGuns && (gunsKeyHeld || gunsMouseHeld)) {
          gunsKeyHeld = false;
          gunsMouseHeld = false;
          if (typeof stopGuns === 'function') stopGuns();
        }
      }
    }

    // -- Scan & DCS HUD loop -----------------------------------------------
    function startScan() {
      if (scanRAF) return;
      const tick = (nowMs) => {
        if (!armed) { scanRAF = null; return; }
        const sp = getNoseScreenPos();
        if (sp) nosePos = sp;

        const p = findClosestToNose(sp || nosePos);
        if (p && !lockedPlayer) { lockOn(p); }
        if (lockedPlayer) {
          const myLLA = geofs.aircraft.instance.llaLocation;
          const lla   = getLivePosition(lockedPlayer.id) || getPlayerLLA(lockedPlayer.marker, lockedPlayer.id);
          const outOfRange = !lla || haversineM(myLLA[0], myLLA[1], lla.lat, lla.lon) > RANGE_M;
          // Independent of camera head angle: keep lock unless target goes out of range or beyond aircraft radar gimbal
          const offGimbal = !lockedViaRadar && lla && getTargetNoseAngleDeg(lla) > RADAR_GIMBAL_DEG;
          if (outOfRange || offGimbal) {
            unlock();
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

    function deployFlares() {
      const now = Date.now();
      if (now - lastFlareTime < FLARE_COOLDOWN) return;
      const ac = geofs.aircraft && geofs.aircraft.instance;
      if (!ac || !ac.llaLocation || !ac.object3d || !ac.object3d.worldRotation) return;
      const lla = ac.llaLocation;
      const wr  = ac.object3d.worldRotation;
      if (!isValidLLA(lla[0], lla[1], lla[2]) || !wr[0] || !wr[1] || !wr[2]) return;
      const origin = Cesium.Cartesian3.fromDegrees(lla[1], lla[0], lla[2]);
      if (!isFiniteVec3(origin)) return;
      lastFlareTime = now;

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
      showNotif('FLARES DEPLOYED', '#ffcc44', 'flares');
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
      const flrBind = CONTROLS.deployFlaresKey ? fmtKey(CONTROLS.deployFlaresKey) : fmtMouse(CONTROLS.deployFlaresMouse);
      const cycK = fmtKey(CONTROLS.cycleWeaponKey);
      return `[${fmtKey(CONTROLS.armToggleKey)}] ${armLbl}  ` +
             `[${gunBind}] GUN  ` +
             `[${mslBind}] MSL  ` +
             `[${cycK}] CYCLE  ` +
             `[S+${cycK}] ${weaponMode === 'gun' ? 'GUN' : 'MSL'}  ` +
             `[${fmtKey(CONTROLS.loadoutToggleKey)}] LOADOUT  ` +
             `[${fmtKey(CONTROLS.radarHideAllKey)}] RADAR  ` +
             `[${fmtKey(CONTROLS.unlockKey)}] UNLOCK  ` +
             `[${fmtKey(CONTROLS.rwrToggleKey)}] THREAT  ` +
             `[${flrBind}] FLR`;
    }

    function isUiTarget(target) {
      if (!target || !target.closest) return false;
      if (radarContainer.contains(target) || armPanel.contains(target) || (typeof rwrContainer !== 'undefined' && rwrContainer.contains(target))) {
        return true;
      }
      return Boolean(target.closest(
        'button, input, select, textarea, a, [role="button"], ' +
        '.geofs-ui-left, .geofs-ui-right, .geofs-ui-bottom, .geofs-ui-top, ' +
        '.geofs-list, .geofs-preference-list, .geofs-map-viewport, .leaflet-container'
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

      if (matchKey(e.key, CONTROLS.deployFlaresKey)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) deployFlares();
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
        deployFlares();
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

    showNotif(`GeoFS Military Addon v9.6 DCS Combat - ${buildControlsHint(false)}`, '#6bff85', 'startup_hint');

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
              spawnExplosion(hitTarget.lla.lat, hitTarget.lla.lon, hitTarget.lla.altMeters);
              showTargetDestroyed(`GUN KILL - ${hitTarget.callsign}`);
              speakBetty('Splash one', 3000);
              if (lockedPlayer && lockedPlayer.id === hitTarget.id) unlock();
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
      `<span>FCR &#9632; APG-77</span>` +
      `<div style="display:flex;gap:5px;align-items:center">` +
      `<span id="rdr-range" style="color:#6bff85;font-size:10px">80NM</span>` +
      `<button id="rdr-mode-btn" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:2px 6px;cursor:pointer">TWS</button>` +
      `<button id="rdr-rng-btn" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:2px 6px;cursor:pointer">RNG</button>` +
      `<button id="rdr-tog-btn" style="background:#001f09;border:1px solid #2ab84d;color:#6bff85;font-family:monospace;font-size:9px;padding:2px 6px;cursor:pointer">HID</button>` +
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
    radarFooter.innerHTML = `<span id="rdr-count">0 TRACKS</span><span id="rdr-braa">NO BUG</span>`;
    radarContainer.appendChild(radarFooter);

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
      if (el.offsetParent === null && window.getComputedStyle(el).position !== 'fixed') return false;
      let cur = el;
      while (cur && cur !== document.body && cur.nodeType === 1) {
        const cs = window.getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        cur = cur.parentElement;
      }
      return true;
    }

    // Elevate genuinely open GeoFS built-in menus/maps above addon overlays without ever dropping radar/ARM below Cesium's mouse layer
    const elevatedGeofsNodes = new Set();
    let hiddenRwrByGeofsOverlay = false;
    function enforceLayerBelowGeofsUi() {
      const openPanels = document.querySelectorAll(
        '.geofs-map-viewport, .geofs-map-container, .geofs-map-list, .geofs-nav, ' +
        '.geofs-toggle-panel, .leaflet-container, .geofs-list, .geofs-preference-list'
      );
      const activeSet = new Set();
      let mapBlocksRadar = false;
      const rRect = radarContainer.getBoundingClientRect();
      const wRect = (typeof rwrContainer !== 'undefined') ? rwrContainer.getBoundingClientRect() : null;
      let mapBlocksRwr = false;

      openPanels.forEach(el => {
        if (!isElementTrulyVisible(el)) return;
        const st = window.getComputedStyle(el);
        if (st.pointerEvents === 'none') return;
        const rect = el.getBoundingClientRect();
        if (rect.width < 120 || rect.height < 120) return;
        if (rect.right <= 10 || rect.left >= window.innerWidth - 10) return;

        activeSet.add(el);
        const curZ = parseInt(st.zIndex, 10);
        if (isNaN(curZ) || curZ < 100) {
          el.style.zIndex = '120';
          elevatedGeofsNodes.add(el);
        }

        const uiLeft = el.closest('.geofs-ui-left, .geofs-ui-right');
        if (uiLeft) {
          activeSet.add(uiLeft);
          const pZ = parseInt(window.getComputedStyle(uiLeft).zIndex, 10);
          if (isNaN(pZ) || pZ < 100) {
            uiLeft.style.zIndex = '120';
            elevatedGeofsNodes.add(uiLeft);
          }
        }

        const overlaps = !(rect.right < rRect.left || rect.left > rRect.right || rect.bottom < rRect.top || rect.top > rRect.bottom);
        if (overlaps && el.classList.contains('leaflet-container')) {
          mapBlocksRadar = true;
        }
        if (wRect && wRect.width > 0 && el.classList.contains('leaflet-container')) {
          const rwrOver = !(rect.right < wRect.left || rect.left > wRect.right || rect.bottom < wRect.top || rect.top > wRect.bottom);
          if (rwrOver) mapBlocksRwr = true;
        }
      });

      // Restore z-index on GeoFS containers once their menu/map closes
      elevatedGeofsNodes.forEach(node => {
        if (!activeSet.has(node)) {
          node.style.zIndex = '';
          elevatedGeofsNodes.delete(node);
        }
      });

      if (mapBlocksRadar && !hiddenByGeofsOverlay) {
        hiddenByGeofsOverlay = true;
        radarContainer.style.visibility = 'hidden';
      } else if (!mapBlocksRadar && hiddenByGeofsOverlay) {
        hiddenByGeofsOverlay = false;
        radarContainer.style.visibility = 'visible';
      }
      hiddenRwrByGeofsOverlay = mapBlocksRwr;
      if (typeof rwrContainer !== 'undefined') {
        rwrContainer.style.visibility = mapBlocksRwr ? 'hidden' : 'visible';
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

    document.getElementById('rdr-mode-btn').addEventListener('click', () => {
      radarScanMode = radarScanMode === 'TWS' ? 'RWS' : 'TWS';
      document.getElementById('rdr-mode-btn').textContent = radarScanMode;
    });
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

    function updateRwrContacts(now) {
      const ac = geofs.aircraft && geofs.aircraft.instance;
      const myLLA = ac && ac.llaLocation;
      if (!myLLA || !isValidLLA(myLLA[0], myLLA[1], myLLA[2])) return;
      const myHdg = (ac.htr && ac.htr[0]) || 0;
      const targets = getAllTargets();
      const nextList = [];
      let hasSpike = false;
      let hasDangerSpike = false;
      let hasNewThreat = false;

      targets.forEach(t => {
        const distM = haversineM(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
        if (distM > RWR_RANGE_M) return;

        const brgToTgt = calcBearingDeg(myLLA[0], myLLA[1], t.lla.lat, t.lla.lon);
        const relAzRad = ((brgToTgt - myHdg) * Math.PI) / 180;

        // Estimate enemy heading from multiplayer state or cached track history
        let enemyHdg = null;
        const u = multiplayer.users && multiplayer.users[t.id];
        if (u && u.htr && u.htr[0] != null) enemyHdg = u.htr[0];
        else if (trackVelCache[t.id] && trackVelCache[t.id].hdg != null) enemyHdg = trackVelCache[t.id].hdg;

        const brgToMe = (brgToTgt + 180) % 360;
        let pointingAtMeDeg = 90;
        if (enemyHdg != null) {
          pointingAtMeDeg = Math.abs((((enemyHdg - brgToMe) + 540) % 360) - 180);
        }

        const isSpike = (distM < 18000 && pointingAtMeDeg <= 22) || (distM < 4500 && pointingAtMeDeg <= 45);
        if (isSpike) {
          hasSpike = true;
          if (distM < 8500) hasDangerSpike = true;
        }
        if (!rwrKnownThreats.has(t.id)) {
          rwrKnownThreats.add(t.id);
          if (distM < 25000) hasNewThreat = true;
        }

        const radiusFrac = isSpike
          ? 0.24 + Math.min(1, distM / 18000) * 0.26
          : 0.58 + Math.min(1, distM / RWR_RANGE_M) * 0.30;

        nextList.push({
          id: t.id,
          tag: t.callsign.replace(/[^A-Za-z0-9]/g, '').substring(0, 2).toUpperCase() || '29',
          relAzRad,
          radiusFrac,
          isSpike,
          distM,
        });
      });

      cachedRwrEmitters = nextList;

      // Prune left threats
      const aliveIds = new Set(nextList.map(e => e.id));
      rwrKnownThreats.forEach(id => { if (!aliveIds.has(id)) rwrKnownThreats.delete(id); });

      if (rwrStateLblEl) {
        if (hasDangerSpike) {
          rwrStateLblEl.textContent = 'LOCK!';
          rwrStateLblEl.style.color = '#ff5555';
        } else if (hasSpike) {
          rwrStateLblEl.textContent = 'SPIKE';
          rwrStateLblEl.style.color = '#ffaa33';
        } else {
          rwrStateLblEl.textContent = 'SCAN';
          rwrStateLblEl.style.color = '#6bff85';
        }
      }

      if (armed && !rwrContainerHidden) {
        if (hasSpike) {
          playRwrChirp('lock');
          if (hasDangerSpike) speakBetty('Warning', 7500);
        } else if (hasNewThreat) {
          playRwrChirp('new');
        }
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
          if (!hiddenRwrByGeofsOverlay && rwrContainer.style.visibility !== 'visible') {
            rwrContainer.style.visibility = 'visible';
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

          // Plot contacts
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
