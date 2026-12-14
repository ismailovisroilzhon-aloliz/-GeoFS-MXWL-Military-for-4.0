# GeoFS-MXWL-Military for 4.0 (0.0.5 Stable & BETA 0.0.11 Multiplayer)

A DCS-inspired military combat userscript suite for **GeoFS 4.0** featuring a collimated fighter HUD, off-boresight JHMCS cueing, Gun Mode / Missile Mode weapon switching, EEGS lead-computing gun sight, APG-77 FCR B-Scope radar, 360-degree Threat Scope, 3D wing-pylon missiles, cockpit audio/voice alerts, and real-time Player-vs-Player (PvP) missile & countermeasure combat sync.

> **Original Author & License Credit:** Based on **GeoFS-MXWL-Military** by **mxwl-mesh-glb**, using 3D missile and pylon models hosted at `github.com/mxwl-mesh-glb/MXWL-ASSETS`. Licensed under **Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)**. See [LICENSE.md](./LICENSE.md) for full attribution, legal terms, and modification log.

---

## Repository Files (Which Script Should You Use?)

This repository provides **two separate userscript files** plus an optional **standalone Cloud Run relay folder**:

| File / Folder | Version | Role | Best For |
| :--- | :--- | :--- | :--- |
| **`GeoFS-MXWL-Military for 4.0-0.0.5.js`** | `0.0.5` | **Stable Classic Edition** | Single-file, standalone Tampermonkey script with classic DCS HUD, FCR B-Scope radar, 3D hardpoints, 20mm guns, and missiles. Needs **no external server**. |
| **`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`** | `0.0.11` | **New Demo / BETA Edition (Full DCS + PvP Multiplayer)** | Everything in `0.0.5` **plus** `Shift+Q` Gun/Missile modes, EEGS gun funnel/pipper, BVR missile physics (PN + loft + energy bleed), Dynamic DLZ, Fox-3 Pitbull countdown, HUD contrast themes + GeoFS HUD suppression, ACM `BORE`/`VS`/JHMCS modes, Chaff vs. Flares split, `\` Threat Scope, GeoFS Nav Map fix, and **real-time multiplayer PvP combat sync** (real Fox 1/2/3 alerts & real countermeasure spoofing). |
| **`relay-server/`** | `1.0.0` | **Multiplayer Combat Relay (Render.com)** | Lightweight, zero-API-key Node.js (`express` + `ws`) server deployed on **Render.com** so `BETA 0.0.11` players can sync radar locks, Fox 1/2/3 launches, gun hits, and flare/chaff spoofing across the internet. |

> **Important:** Enable only **one** userscript (`0.0.5` **or** `BETA 0.0.11`) in Tampermonkey/Violentmonkey at a time so they do not duplicate HUD overlays or key listeners.

---

## 1. Stable Classic Edition (`GeoFS-MXWL-Military for 4.0-0.0.5.js`)

A lightweight, proven standalone build containing all core systems:

- **Clean Default Spawn & Anytime Loadout (`I`):**
  - Aircraft spawns completely clean (**0 missiles** mounted).
  - Press **`I`** on the ground or mid-flight to open the upper-right Loadout Panel, mix up to **3 missile types**, or click **`MISSILE FREE (CLEAN)`** to remove all stores.
- **3D Wing & Fuselage Hardpoints + 5-Stage LOD Missiles:**
  - Dedicated pylon slots for **Su-35** (up to 14), **F/A-18** (up to 8), **F-16** (up to 6), and **Rafale** (up to 6).
  - Automatic 5-stage 3D LOD model switching at camera distances `150m / 400m / 1000m / 3000m` (`LOD_PERF_CAP = 50`).
- **Collimated DCS HUD & Off-Boresight HMCS (`L`):**
  - Displays airspeed, altitude, Mach, G-load, Radar Altimeter, vertical speed, heading tape, roll arc, pitch ladder, 0-degree horizon line, and drift-compensated Flight Path Marker.
  - Anchors to the cockpit HUD glass and switches to off-boresight HMCS target boxes when looking sideways.
- **APG-77 FCR B-Scope Radar (`U` / `Backspace`):**
  - Draggable radar window with `20 / 40 / 80 / 160 NM` range steps, **RWS / TWS / STT** lock modes, target aspect (`HOT / COLD / FLANK`), click-to-lock radar blips, and BRAA readout.
- **20mm Cannon (`W`), Missiles (`D`), Flares (`MMB`) & 3D Explosions:**
  - Ballistic 20mm gun tracers, missile smoke trails, depth-tested distance-scaled 3D explosions, and GeoFS-safe keybindings (keeps mouse camera, zoom, rudder `,`/`.`, reset `R`, and control-mode keys free).

---

## 2. New BETA Demo Edition (`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`) â€” Every Feature Explained

The **`BETA 0.0.11`** build includes everything from `0.0.5` plus full DCS-style BVR combat systems, HUD clarity improvements, countermeasures, and real player-vs-player multiplayer synchronization.

### A. True Gun Mode vs. Missile Mode (`Shift + Q`)

Weapon selection and HUD symbology are fully synchronized (just like Master Mode switching in an F-16 or F/A-18):

- **`Q`** keeps its original job: cycling through the missile types currently loaded on your aircraft.
- **`Shift + Q`** toggles between **Missile Mode** and **Gun Mode**:
  - **Missile Mode (`MSL`):**
    - Displays Missile HUD elements: ACM seeker reticle, large ASE steering circle, Target Locator Line, `SHOOT` cue, Dynamic Launch Zone (`Rmax` / `Rtr` / `Rmin`), Time-of-Flight (`TOF`) / Pitbull (`A##`) countdowns, and Sidewinder IR seeker search/lock tone (for IR missiles).
    - **Hides** the curved EEGS gun funnel lines and moving lead pipper.
  - **Gun Mode (`GUN`):**
    - Updates the active HUD mode indicator to **`20MM GUN / EEGS MODE`** and mutes IR missile growl.
    - **Hides** missile steering circles, ACM/VS seeker bars, and missile DLZ clutter.
    - Displays the **two curved green EEGS stadiametric gun funnel lines** calibrated to fighter wingspan.
    - When a target is locked, calculates and renders the **Level V 3D lead-computing gun pipper**, solving ownship velocity carry cancellation, target 3D ECEF velocity lead, and M61A1 20mm (`1,050 m/s`) gravity drop â€” showing **`IN RNG`** when under **1,150 m**.
- **20mm M61A1 Vulcan Cannon (`W`) & Gun Kills:**
  - Fires visible ballistic tracer bursts with synthesized rotary-cannon gunfire audio and barrel spin-down whirr.
  - Tracks 3D bullet-segment proximity to aircraft: triggers orange impact sparks on the target, flashes **`X HIT X`** on your HUD, sends live `gun_hit` damage to the target player in multiplayer, and triggers an explosion + **`GUN KILL`** after **5 hits**.

### B. Clear-View HUD Overhaul, Themes (`Shift + H`) & Built-in GeoFS HUD Suppression

- **GeoFS Built-in HUD Suppression:** When Master Arm (**`L`**) is turned **ON**, the script automatically locates and hides GeoFS's built-in cockpit/HUD glass text overlays so the two HUDs never double-stack or turn unreadable. Disarming (**`L`**) restores GeoFS's original HUD cleanly.
- **High-Readability Layout:** Widened pitch ladder / tape spacing to prevent text overlap, clipped HUD pitch ladders cleanly above the heading tape, added dark outlines around every HUD letter/line, and placed a subtle dark backing strip behind the bottom keybind legend.
- **HUD Day / Hi-Con / Amber Switch (`Shift + H` or `DAY/HIC/AMB` button on FCR):**
  - **`DAY`**: Standard crisp DCS green phosphor HUD.
  - **`HI-CON`** (`HIC`): Brighter green + heavy dark outlines and darker boxed backgrounds for high glare, bright clouds, and desert terrain.
  - **`AMBER`** (`AMB`): Low-glare amber cockpit theme suited for dusk/night flying.

### C. Realistic BVR Missile Kinematics, Lofting & Pitbull (`T -> A`)

Instead of flying in a straight line at constant speed, every missile in `BETA 0.0.11` runs real-time 3D aerodynamic & guidance physics:

- **Proportional Navigation (PN) Lead-Pursuit:** Missiles compute target line-of-sight rotation rate and steer ahead to intercept moving jets rather than chasing their tail.
- **Lofted Trajectory:** Long-range BVR missiles (`AIM-120`, `R-77`, `R-27EA`, `R-27R`, `R-33`) automatically pitch upward into thinner air when launched beyond `10 NM` for greater range and terminal speed.
- **Rocket Burn + Energy Bleed:** Each missile accelerates during its specific motor burn duration, bleeds speed due to atmospheric drag (scaled by altitude) and high-G turns, and can miss or fall out of the sky (`MISSED - TARGET EVADED`, `MISSED - LOCK LOST`, `TRASHED - LOW ENERGY`, `TRASHED - FUEL EXHAUSTED`, `TRASHED - IMPACT TERRAIN`).
- **Fox 3 Active Pitbull Countdown (`T -> A`):**
  - After firing a Fox 3 missile (`AIM-120`, `R-77`, `R-27EA`), the HUD counts down **`T##`** while your aircraft's radar provides mid-course guidance.
  - Once the missile closes within its active seeker distance (~15â€“15.5 km) or terminal window, its onboard radar turns on (**"Pitbull"**) and the HUD switches to **`PITBULL A##`**, meaning you can break your radar lock ("crank") and defend while the missile finishes tracking independently.
- **Dynamic Launch Zone (DLZ):**
  - Right-hand HUD range bar scales **`Rmax`** (maximum aerodynamic launch range), **`Rtr` / `Rne`** (No-Escape Zone), and **`Rmin`** dynamically in real time based on your altitude, Mach speed, and whether the target is **HOT** (flying toward you) or **COLD** (running away).

#### Complete Missile Specification Table (`BETA 0.0.11`)

| Missile | Fox Class | Seeker | Defeated By | Max Mach | Max G | Max Range | Rtr (No-Escape) | Pitbull | Loft | Off-Boresight |
| :--- | :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`AIM-9`** | **Fox 2** | IR (Heat) | **Flares** (`MMB`) | `2.5 M` | `35 G` | `18.5 km` (`10 NM`) | `6.5 km` | â€” | No | `40Â°` |
| **`R-73`** | **Fox 2** | IR (Heat) | **Flares** (`MMB`) | `2.6 M` | `42 G` | `22.0 km` (`12 NM`) | `8.2 km` | â€” | No | `55Â°` |
| **`R-27T`** | **Fox 2** | IR (Heat) | **Flares** (`MMB`) | `4.0 M` | `28 G` | `36.0 km` (`19 NM`) | `13.5 km` | â€” | No | `35Â°` |
| **`AIM-9C`** | **Fox 1** | SARH (Radar) | **Chaff** (`Shift+C`) | `2.6 M` | `26 G` | `24.0 km` (`13 NM`) | `8.2 km` | â€” | No | `18Â°` |
| **`R-27R`** | **Fox 1** | SARH (Radar) | **Chaff** (`Shift+C`) | `4.2 M` | `28 G` | `42.0 km` (`23 NM`) | `15.5 km` | â€” | Yes | `18Â°` |
| **`R-33`** | **Fox 1** | SARH (Radar) | **Chaff** (`Shift+C`) | `4.5 M` | `20 G` | `50.0 km` (`27 NM`) | `22.0 km` | â€” | Yes | `14Â°` |
| **`AIM-120`** | **Fox 3** | ARH (Active Radar) | **Chaff** (`Shift+C`) | `4.0 M` | `38 G` | `50.0 km` (`27 NM`) | `19.5 km` | `15.0 km` | Yes | `25Â°` |
| **`R-77`** | **Fox 3** | ARH (Active Radar) | **Chaff** (`Shift+C`) | `4.0 M` | `40 G` | `48.0 km` (`26 NM`) | `18.5 km` | `15.0 km` | Yes | `28Â°` |
| **`R-27EA`** | **Fox 3** | ARH (Active Radar) | **Chaff** (`Shift+C`) | `4.5 M` | `32 G` | `50.0 km` (`27 NM`) | `21.0 km` | `15.5 km` | Yes | `22Â°` |

### D. ACM Dogfight Sub-Modes (`Shift + E`) & Off-Boresight JHMCS

Press **`Shift + E`** (or click **`BOR` / `VS`** on the FCR header) in Missile Mode to toggle Air Combat Maneuvering acquisition modes:

- **`BORE` (Boresight):** Auto-acquires targets inside a `10Â°` nose cone straight ahead.
- **`VS` (Vertical Scan):** Draws a vertical acquisition bar above the nose (`-5Â°` to `+35Â°` elevation, `Â±4.5Â°` azimuth) so you can auto-lock targets you are pulling lead on during a tight high-G dogfight turn.
- **Off-Boresight JHMCS Seeker Slaving:** In cockpit view, turning your pilot's camera sideways/up hides the fixed front HUD glass and projects a helmet-mounted cueing reticle onto your view. High-off-boresight IR missiles (`R-73` up to `55Â°`, `AIM-9` up to `40Â°`) can slave directly to your look direction for sideways snapshots.

### E. Countermeasures: Flares vs. Chaff (`MMB` & `Shift + C`)

Countermeasures are separated into **two distinct systems** matching real fighter jets:

| Countermeasure | Keybind | Visual Effect | What It Defeats | What It Does NOT Defeat |
| :--- | :--- | :--- | :--- | :--- |
| **Flares** | **`MMB`** *(in `F+C` or `FLR` program)* | Bright hot white/orange burning decoys dropped behind your aircraft | **Fox 2** Heat-Seeking IR Missiles (`AIM-9`, `R-73`, `R-27T`) | Fox 1 & Fox 3 Radar Missiles |
| **Chaff** | **`Shift + C`** directly, or **`MMB`** *(in `F+C` or `CHF` program)* | Pale blue-white metallic radar dipole clouds deployed behind your jet | **Fox 1** SARH (`AIM-9C`, `R-27R`, `R-33`) & **Fox 3** ARH (`AIM-120`, `R-77`, `R-27EA`) Radar Missiles | Fox 2 Heat-Seeking IR Missiles |

- Use the **`F+C` / `FLR` / `CHF`** button on the FCR radar header to choose what **`Middle Mouse Button (MMB)`** releases (`F+C` = both, `FLR` = Flares only, `CHF` = Chaff only). **`Shift + C`** always fires Chaff immediately without pressing `C` alone (keeping GeoFS's `C` camera key free).

### F. 360-Degree Circular Threat Scope (`\`) & Real-Only Fox 1 / Fox 2 / Fox 3 Warnings

- Toggle the bottom-right circular Threat Scope anytime using **`\` (backslash)** (comma `,` and period `.` remain dedicated to GeoFS rudder).
- Displays a clock-facing (`12 / 3 / 6 / 9`) RWR ring showing surrounding aircraft.
- **100% Real Threat Detection Only (No Fake Alerts):**
  - Alerts **never** trigger just because another jet's nose happens to point in your general direction.
  - Warnings appear **only** when another real multiplayer player running `BETA 0.0.11` actively radar-locks you or launches a real missile at you:
    - **`RDR LOCK: <CALLSIGN>`** / **`LOCK!`** â€” Another player has an active STT radar lock on your jet.
    - **`FOX 1 INBOUND (<MISSILE>) <NM>NM T-<ETA>S -> POP CHAFF!`** â€” Real SARH missile inbound; deploy **Chaff (`Shift + C`)**.
    - **`FOX 2 INBOUND (<MISSILE>) <NM>NM T-<ETA>S -> POP FLARES!`** â€” Real IR missile inbound; deploy **Flares (`MMB`)**.
    - **`FOX 3 LAUNCH` / `PITBULL FOX 3 (<MISSILE>) <NM>NM T-<ETA>S -> POP CHAFF!`** â€” Real active radar missile inbound (and live Pitbull warning); crank/notch and pop **Chaff (`Shift + C`)**.
  - Incoming enemy missiles appear directly on the circular Threat Scope as pulsing **`F1` / `F2` / `F3`** symbols showing bearing and distance.

### G. Real-Time PvP Multiplayer Combat Sync (Play With Friends!)

Two or more friends flying together in GeoFS with **`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`** installed can fight each other in real time via the standalone `relay-server` hosted on **Render.com**:

1. **Synced Radar Locks:** Locking a friend sends live `radar_lock` events so their RWR Threat Scope and HUD immediately flash `LOCK!`.
2. **Synced 3D Missiles:** Firing a missile streams real-time missile coordinates, missile type (`AIM-9`, `AIM-120`, etc.), Fox class (`FOX 1 / 2 / 3`), and Pitbull state so **both the shooter and the defender** see the 3D missile rocket smoke flying across the sky.
3. **Real Countermeasure Spoofing:** When the defender pops **Flares** against an incoming **Fox 2** or **Chaff** against a **Fox 1 / Fox 3**, the combat sync reports the decoy to the shooter's guidance loop. If spoofed, the attacker's missile physically breaks track, curves away toward the flare/chaff cloud, detonates harmlessly, and reports `SPOOFED BY FLARES` / `SPOOFED BY CHAFF` (to shooter) and `EVADED` (to defender).
4. **Synced Gun Hits & Kills:** Scoring `20mm` hits on another player flashes incoming damage on their screen and registers synced `GUN KILL` / `SPLASH ONE` explosions.
5. **Connection Indicator (`MP WS` / `MP HTTP`):** The center badge of the FCR radar footer displays your live link status and pilot count in the combat room (e.g., `MP WS (2)`).
6. **Custom Private Friend Rooms:** Edit `combatRoom: 'global'` inside `CONTROLS` to any matching string (for example `'squadron1'`) if you only want combat events between your group of friends.

### H. GeoFS Navigation Map Compatibility Fix & Cockpit Audio

- **GeoFS Navigation Map Fix:** Opening GeoFS's in-game Map / Navigation overlay automatically lowers and hides floating FCR / Threat Scope / Arm overlays temporarily so every map button, zoom control, and route pin stays visible and clickable, then cleanly restores them when you close the map.
- **Synthesized Cockpit Audio & Voice Alerts:** Web Audio API Sidewinder IR growl/lock squeal, M61A1 cannon + barrel spin-down, ALR-56M RWR lock/missile chirps, countermeasure pop sound, and spoken alerts (*"Pull up"*, *"Over G"*, *"Warning"*, *"Splash one"*). Any channel can be muted inside `CONTROLS`.

---

## Complete Controls Reference

All bindings stay clear of GeoFS camera views (`C`, mouse orbit/zoom), engine (`E`), flaps, rudder (`,`, `.`), reset (`R`), and control-mode (`K`, `M`, `J`) shortcuts:

| Key / Mouse | `0.0.5` | `BETA 0.0.11` | Action |
| :--- | :---: | :---: | :--- |
| **`L`** | Yes | Yes | Toggle Master Arm & DCS HUD On/Off *(suppresses GeoFS HUD in `BETA 0.0.11`)* |
| **`W`** *(hold)* | Yes | Yes | Fire 20mm M61A1 Vulcan Cannon continuously |
| **`D`** *(press)* | Yes | Yes | Launch selected missile at locked target *(10s cooldown)* |
| **`Q`** | Yes | Yes | Cycle between loaded missile types |
| **`Shift + Q`** | â€” | Yes | Toggle **Gun Mode (`20MM GUN / EEGS`)** vs **Missile Mode (`MSL`)** |
| **`Shift + E`** | â€” | Yes | Toggle ACM Dogfight Sub-Mode: **Boresight (`BORE`)** vs **Vertical Scan (`VS`)** |
| **`Shift + H`** | â€” | Yes | Cycle HUD Theme: **DAY** / **HI-CON** / **AMBER** |
| **`Shift + C`** | â€” | Yes | Deploy **Chaff** radar decoys immediately |
| **`Middle Mouse (MMB)`** | Yes *(Flares)* | Yes | Deploy active Countermeasure Program (**`F+C`** / **`FLR`** / **`CHF`**) |
| **`Y`** | Yes | Yes | Unlock current radar/HUD target |
| **`I`** | Yes | Yes | Open / Close Loadout Manager anytime (ground or mid-flight) |
| **`U`** | Yes | Yes | Show / Hide FCR Radar window |
| **`Backspace`** | Yes | Yes | Collapse / Expand FCR Radar screen (`HID` / `SHW`) |
| **`\`** *(backslash)* | â€” | Yes | Show / Hide 360-degree Threat Scope |

> **Customize Any Binding:** Edit the `CONTROLS` object near the top of either file (`lines 41â€“58` in `0.0.5`, or `lines 41â€“75` in `BETA 0.0.11`). Setting any binding to `null` disables it.

---

## Installation & Relay Server Setup (Render.com)

### Installing in Tampermonkey / Violentmonkey

1. Install **Tampermonkey** or **Violentmonkey** in your browser.
2. Create a new userscript and paste **one** of the two files:
   - **Stable Classic:** `GeoFS-MXWL-Military for 4.0-0.0.5.js`
   - **New BETA Demo:** `GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`
3. Save and open **GeoFS 4.0** (`https://www.geo-fs.com/geofs.php` or `https://beta.geo-fs.com/geofs.php`).
4. Press **`I`** to equip your missiles (or fly clean), **`L`** to arm and turn on the DCS HUD, **`Shift + Q`** to switch between Missile Mode and Gun Mode, and **`\`** to open/hide the Threat Scope.

### Connecting to Your Render.com Combat Relay (`relay-server/`)

1. The **`relay-server/`** folder (`server.js`, `package.json`, `Dockerfile`, `.dockerignore`) runs on **Render.com**'s free Node.js tier (no credit card or paid API keys needed; see [`relay-server/README.md`](./relay-server/README.md)).
2. Copy your live Render service URL (for example `https://your-service.onrender.com`) and paste it at the top of `combatServerUrls` inside `CONTROLS` in `GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`.
3. When the first pilot connects after 15 minutes of inactivity, Render's free tier may take ~30â€“50 seconds to wake upâ€”once awake, the bottom of your FCR radar box turns green with **`MP WS (N)`** or **`MP HTTP (N)`**!

---

## Credits & License

- **Original Work & 3D Asset Repository (`MXWL-ASSETS`):** Copyright (c) 2026 **mxwl-mesh-glb**
- **License:** [Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)](https://creativecommons.org/licenses/by-nc/4.0/)
- See [LICENSE.md](./LICENSE.md) for full legal terms, attribution, and modification history. **Non-commercial use only.**
