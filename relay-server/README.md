# GeoFS-MXWL Combat Relay Server (Google Cloud Run)

A tiny, zero-API-key Node.js (`express` + `ws`) multiplayer relay that forwards real-time PvP combat events (`radar_lock`, `missile_launch`, `missile_update`, `missile_result`, `cms_deploy`, `gun_hit`) between GeoFS players running **`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`**.

- **Zero Paid APIs / Zero Database:** Runs completely in memory. No Gemini key or database is needed.
- **Included Files:** `server.js`, `package.json`, `Dockerfile`, `.dockerignore`.

---

## Deploying to Google Cloud Run (From Your GitHub Repo)

1. Copy this `relay-server/` folder into your GitHub repository.
2. Open **[Google Cloud Run Console](https://console.cloud.google.com/run)** and click **Connect Repo / Deploy Service**.
3. Choose **Continuously deploy from a repository (Source or GitHub)**:
   - Connect your GitHub repository (`GeoFS-MXWL-Military-for-4.0`).
   - In **Build Configuration**, set **Build Context Directory** to `/relay-server` (and pick **Dockerfile** or **Node.js**).
4. Set **Authentication** to **Allow public access (Allow unauthenticated invocations)** so Tampermonkey browsers on `geo-fs.com` can connect without Google login.
5. Click **Create / Deploy**. Cloud Run will give you a permanent URL like:
   ```text
   https://geofs-combat-relay-xxxxxxxxxx-xx.a.run.app
   ```
6. **Enable WebSockets (Recommended Settings in Cloud Run):**
   - Request timeout: `3600` seconds (keeps WebSocket connections open cleanly during long flights).
   - Session affinity: Optional (keep `max instances = 1` on free tier so all players share the same in-memory rooms!).

### Connect Your Script to Cloud Run

Open **`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`**, find `combatServerUrls` inside `CONTROLS`, and put your new Cloud Run URL at the top:

```js
combatServerUrls: [
  'https://YOUR-CLOUD-RUN-URL.a.run.app',
],
```

*(Note: Keep **Maximum instances = 1** in Cloud Run so everyone connects to the same in-memory room, and **Minimum instances = 0** to stay within Cloud Run's free tier.)*

### Optional: Deploy Using CLI Instead

If you prefer the Google Cloud CLI from inside the `relay-server/` folder:

```bash
gcloud run deploy geofs-combat-relay \
  --source . \
  --allow-unauthenticated \
  --max-instances 1 \
  --min-instances 0 \
  --timeout 3600
```
