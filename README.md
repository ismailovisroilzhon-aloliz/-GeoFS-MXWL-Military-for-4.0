# GeoFS-MXWL-Military (v9.6 DCS Combat)

A DCS-inspired military combat userscript addon for **GeoFS 4.0** featuring a collimated fighter HUD, Gun Mode / Missile Mode weapon selection, EEGS lead-computing gun sight, APG-77 B-Scope radar, 360-degree Threat Scope, 3D wing-pylon missiles, synthesized fighter audio, and depth-tested 3D explosions.

> **Original Author & License Credit:** Based on **GeoFS-MXWL-Military** by **mxwl-mesh-glb**, using 3D missile and hardpoint models hosted at `github.com/mxwl-mesh-glb/MXWL-ASSETS`. Licensed under **CC BY-NC 4.0** (Non-Commercial). See [LICENSE.md](./LICENSE.md) for full attribution, license terms, and list of modifications.

---

## Features

- **Clean Default Configuration & Anytime Loadout (`I`):**
  - Spawns with **0 missiles** equipped (completely clean aircraft).
  - Press **`I`** on the ground or mid-flight to open the upper-right Loadout Panel, mix up to **3 missile types**, or strip all weapons back to **MISSILE FREE (CLEAN)**.
- **3D Wing Hardpoints & LOD Missiles:**
  - Supported airframes with wing/fuselage pylons: **Su-35** (up to 14), **F/A-18** (up to 8), **F-16** (up to 6), and **Rafale** (up to 6).
  - Supported missiles: `AIM-9`, `AIM-9C`, `AIM-120`, `R-27EA`, `R-27R`, `R-27T`, `R-33`, `R-73`, and `R-77` with automatic 5-stage LOD distance switching.
- **DCS-Style Collimated HUD & Off-Boresight HMCS (`L`):**
  - Displays airspeed, altitude, Mach, G-load, Radar Altimeter, VS, heading tape, roll arc, pitch ladder, 0-degree horizon line, and drift-compensated Flight Path Marker.
  - Anchors to the front HUD glass in cockpit view; turning the pilot's head away automatically hides the front glass and switches to off-boresight JHMCS target diamonds and TD boxes.
- **Gun Mode vs. Missile Mode (`Shift + Q`):**
  - **Missile Mode (`MSL`):** Displays scanning ACM seeker circle, large ASE steering circle, Target Locator Line, `SHOOT` cue, Dynamic Launch Zone (`Rmax` / `Rne` / `Rmin` & TTI), and Sidewinder IR seeker growl for heat-seeking missiles.
  - **Gun Mode (`GUN`):** Hides missile aiming clutter and IR growl, showing **`20MM GUN / EEGS MODE`**, the two curved EEGS gun funnel lines, a Level V **lead-computing pipper** (`IN RNG` under 1,150 m) for locked targets, and compact gun closure/range data.
- **20mm M61A1 Vulcan Cannon (`W`) & Air-to-Air Hit Detection:**
  - Continuous rotary-cannon audio with barrel spin-down whirr.
  - Ballistic tracers with ownship velocity carry, radial gravity drop, spark impacts, HUD `X HIT X` confirmation, and an explosion `GUN KILL` after 5 hits.
- **APG-77 FCR B-Scope Radar (`U` / `Backspace`):**
  - Supports **TWS**, **RWS**, and automatic **STT** lock readouts (`20 / 40 / 80 / 160 NM` ranges), BRAA & aspect (`HOT / COLD / FLANK`), click-to-lock blips, and draggable window.
- **360-Degree Circular Threat Scope (`\`):**
  - Clock-oriented (`12 / 3 / 6 / 9`) warning scope tracking nearby jets and flashing **`SPIKE`** / **`LOCK!`** with warning chirps when another aircraft points/closes within threat parameters.
- **Cockpit Audio, Voice Alerts & 3D Explosions:**
  - Web Audio Sidewinder IR search hum & lock squeal, RWR chirps, countermeasure flares (`MMB`), spoken cockpit alerts (*"Pull up"*, *"Over G"*, *"Warning"*, *"Splash one"*), and 3D depth-tested distance-scaled explosions.

---

## Controls

All weapon and panel bindings avoid GeoFS camera, zoom, flaps, rudder (`,`, `.`), reset (`R`), and control-mode (`K`, `M`, `J`) shortcuts:

| Key / Button | Action |
| :--- | :--- |
| **`L`** | Toggle Master Arm & DCS HUD On/Off |
| **`W`** *(hold)* | Fire 20mm Vulcan Cannon continuously |
| **`D`** *(press)* | Launch selected missile at locked target |
| **`Q`** | Cycle between loaded missile types |
| **`Shift + Q`** | Switch between **Gun Mode** and **Missile Mode** |
| **`Y`** | Unlock current target |
| **`I`** | Open / Close Loadout Panel (ground or mid-flight) |
| **`U`** | Show / Hide FCR Radar window |
| **`Backspace`** | Collapse / Expand FCR Radar screen (`HID` / `SHW`) |
| **`\`** *(backslash)* | Show / Hide Circular Threat Scope |
| **`Middle Mouse (MMB)`** | Deploy Countermeasure Flares |

> You can customize any key binding or toggle individual audio channels (`enableIrGrowl`, `enableGunAudio`, `enableRwrAudio`, `enableVoiceAlerts`) inside the `CONTROLS` block near the top of `GeoFS-MXWL-Military-v9.6.txt`.

---

## Installation

1. Install a userscript manager such as **Tampermonkey** or **Violentmonkey**.
2. Create a new userscript and paste the contents of `GeoFS-MXWL-Military-v9.6.txt`.
3. Save and open **GeoFS 4.0** (`https://www.geo-fs.com/geofs.php` or `https://beta.geo-fs.com/geofs.php`).
4. Press **`I`** to equip your missiles (or leave clean), **`L`** to engage Master Arm, and **`Shift + Q`** to switch between Missile Mode and Gun Mode.

---

## Credits & License

- **Original Work & 3D Asset Repository:** Copyright (c) 2026 **mxwl-mesh-glb**
- **License:** [Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)](https://creativecommons.org/licenses/by-nc/4.0/)
- See [LICENSE.md](./LICENSE.md) for the complete license terms and change log. This project is strictly **non-commercial**.
