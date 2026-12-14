# License

Copyright (c) 2026 mxwl-mesh-glb

--- LICENSE TERMS --- This project is licensed under the Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0) License.

Under this license, you are free to share and adapt the material for non-commercial purposes, provided you give appropriate credit to the original author, provide a link to the license, and indicate if changes were made.

Thank You

Visit: https://creativecommons.org/licenses/by-nc/4.0/ for the full legal terms.

---

## Attribution & Derivative Notice

This repository contains an adapted and extended version of **GeoFS-MXWL-Military**, originally created by **mxwl-mesh-glb**, and uses external 3D missile and hardpoint assets (`MXWL-ASSETS`) hosted by the original author.

- **Original Author:** mxwl-mesh-glb
- **License:** Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)
- **Full Legal Terms:** https://creativecommons.org/licenses/by-nc/4.0/
- **No Endorsement / No Warranty:** Adaptations in this repository are independent community modifications and do not imply endorsement by the original author. The material is provided as-is without warranty of any kind.
- **Non-Commercial Use Only:** You may not use this material or any derivative work for commercial purposes, and you may not apply legal terms or technological measures that restrict others from doing anything the license permits.

## Summary of Changes Made to the Original Work

In compliance with the **CC BY-NC 4.0** requirement to indicate modifications across both `GeoFS-MXWL-Military for 4.0-0.0.5.js` (`v9.5` Stable) and `GeoFS-MXWL-Military BETA for 4.0-0.0.11.js` (`v10.0` Demo Edition, plus optional `relay-server/`):

1. **DCS-Style HUD, Built-in HUD Suppression & Contrast Themes (`renderDcsHud`):** Added a collimated HUD featuring pitch ladder, 0-degree horizon line, flight path marker, airspeed/altitude/heading tapes, G-load, Mach, Radar Altimeter, vertical speed, Dynamic Launch Zone (DLZ), `DAY` / `HI-CON` / `AMBER` modes (`Shift + H`), GeoFS HUD overlay suppression while armed, and cockpit-glass projection anchoring with off-boresight JHMCS cueing.
2. **Weapon Mode Switching (`Shift + Q`):** Added a true Gun Mode (`20MM GUN / EEGS MODE`) vs. Missile Mode selector synchronizing HUD symbology and IR seeker audio while keeping `Q` missile cycling and `W`/`D` firing controls intact.
3. **EEGS Gun Sight, 20mm Audio & Hit Detection:** Added curved stadiametric EEGS gun funnel lines, a 3D ECEF Level V lead-computing gun pipper, synthesized M61A1 20mm rotary cannon sound, and real 3D tracer segment-to-target hit sparks, HUD hit flashes, and 5-hit gun kills.
4. **Realistic BVR Missile Kinematics & ACM Sub-Modes (`Shift + E`):** Added 3D Proportional Navigation lead-pursuit, long-range lofting, burn/drag energy bleed, `MISSED` / `TRASHED` outcomes, Dynamic DLZ (`Rmax`/`Rtr`/`Rmin`), Fox 3 Pitbull countdown (`T -> A`), and ACM `BORE` / `VS` Vertical Scan + high-off-boresight JHMCS seeker slaving.
5. **APG-77 B-Scope Radar, 360-Degree Threat Scope (`\`) & Split Countermeasures (`MMB` / `Shift + C`):** Upgraded the radar to RWS/TWS/STT modes with BRAA/aspect readouts, click-to-lock, `[U]` hide toggle, added a draggable circular Threat Scope (`\` toggle), separated **Flares** (anti-Fox 2) from **Chaff** (anti-Fox 1/3), and fixed GeoFS Navigation Map z-index interference.
6. **Real-Time PvP Multiplayer Sync & Real-Only Fox Alerts (`relay-server/`):** Added a standalone Node.js (`express` + `ws`) WebSocket/HTTP combat relay deployed on Render.com for real player-vs-player radar locks, live 3D missiles, `FOX 1` / `FOX 2` / `FOX 3` alerts, 20mm gun hits, and real countermeasure spoofing (with synthetic/fake nose-pointing alerts removed).
7. **Audio, Voice Alerts, Clean Startup Loadout & GeoFS Key Conflict Fixes:** Added Sidewinder IR search/lock growl, Threat Scope chirps, cockpit voice alerts (*"Pull up"*, *"Over G"*, *"Warning"*, *"Splash one"*), missile-free default spawn with `[I]` loadout menu, depth-tested 3D explosions, and GeoFS-safe keybindings.
