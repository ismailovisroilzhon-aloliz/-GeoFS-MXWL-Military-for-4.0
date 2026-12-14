# GeoFS-MXWL Combat Relay Server (Render.com & Cloud Run)

A tiny, zero-API-key Node.js (`express` + `ws`) multiplayer relay that forwards real-time PvP combat events (`radar_lock`, `missile_launch`, `missile_update`, `missile_result`, `cms_deploy`, `gun_hit`) between GeoFS players running **`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`**.

- **Zero Paid APIs / Zero Database:** Runs completely in memory. No Gemini key, database, or billing card is required.
- **Included Files:** `server.js`, `package.json`, `Dockerfile`, `.dockerignore`.

---

## Deploying to Render.com (Free Tier â€” No Credit Card Needed)

1. Push this `relay-server/` folder into your GitHub repository.
2. Sign in to **[Render.com](https://render.com)** with GitHub, click **New +** -> **Web Service**, and select your repository.
3. Configure the build settings:
   - **Root Directory:** `relay-server`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free` (`$0/month`)
4. Click **Deploy Web Service**. Once live, Render gives you a permanent HTTPS/WSS URL such as:
   ```text
   https://your-service-name.onrender.com
   ```
5. **Health Check Path (Optional):** `/api/health`

*(Note: Render's free instance automatically sleeps after 15 minutes of zero players and takes ~30â€“50 seconds to wake up when the first player loads GeoFS. Once awake, WebSocket combat sync runs continuously in real time while players are flying.)*

### Connect Your Userscript to Render

Open **`GeoFS-MXWL-Military BETA for 4.0-0.0.11.js`**, find `combatServerUrls` inside `CONTROLS`, and add your Render URL at the top:

```js
combatServerUrls: [
  'https://your-service-name.onrender.com',
],
```

---

## Alternative: Google Cloud Run (Optional)

If you ever migrate this folder to Google Cloud Run (requires a GCP Billing Account for Cloud Run's free tier):

```bash
gcloud run deploy geofs-combat-relay \
  --source . \
  --allow-unauthenticated \
  --max-instances 1 \
  --min-instances 0 \
  --timeout 3600
```
