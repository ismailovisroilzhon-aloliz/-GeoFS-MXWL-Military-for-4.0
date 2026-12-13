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

In compliance with the **CC BY-NC 4.0** requirement to indicate modifications:

1. **DCS-Style HUD & Cockpit-Locked HMCS (`renderDcsHud`):** Added a collimated green phosphor HUD featuring pitch ladder, 0-degree horizon line, flight path marker, airspeed/altitude/heading tapes, G-load, Mach, Radar Altimeter, vertical speed, Dynamic Launch Zone (DLZ), and cockpit-glass projection anchoring with off-boresight JHMCS target cueing.
2. **Weapon Mode Switching (`Shift + Q`):** Added a true Gun Mode (`20MM GUN / EEGS MODE`) vs. Missile Mode selector synchronizing HUD symbology and IR seeker audio while keeping `Q` missile cycling and `W`/`D` firing controls intact.
3. **EEGS Gun Sight, 20mm Audio & Hit Detection:** Added a curved stadiametric EEGS gun funnel, a 3D ECEF Level V lead-computing gun pipper, synthesized M61A1 20mm rotary cannon sound, and real 3D tracer segment-to-target hit sparks, HUD hit flashes, and multi-hit gun kills.
4. **APG-77 B-Scope Radar & 360-Degree Threat Scope:** Upgraded the radar to RWS/TWS/STT modes with BRAA/aspect readouts, click-to-lock, `[U]` hide toggle, and added a draggable circular Threat Scope (`[\]` toggle) with search/spike/lock detection.
5. **Audio & Voice Alerts:** Added Sidewinder IR seeker search/lock growl (`AIM-9`, `R-73`, `R-27T`), Threat Scope chirps, and cockpit safety/kill voice alerts (*"Pull up"*, *"Over G"*, *"Warning"*, *"Splash one"*).
6. **Clean Startup Loadout, 3D Explosions & GeoFS Key Conflict Fixes:** Set default aircraft loadout to missile-free (`0` missiles) with an anytime `[I]` upper-right loadout configurator and `MISSILE FREE (CLEAN)` option; implemented depth-tested, distance-scaled 3D explosions; and moved weapon/UI bindings away from GeoFS camera, mouse zoom, rudder, reset, and control-mode keys.
