# ⚡ NETPULSE — Self-Hosted Internet Speed Test

Open-source, no tracking, no ads. Runs entirely on your own server.

## Features
- **Latency** — 12-sample RTT test against your own server
- **Download** — 3 parallel streams from `/api/download`, sampled every 150 ms
- **Upload** — parallel POSTs to `/api/upload`, server-side byte counting
- **Live waveform** & animated speedometer gauge
- **Client IP detection** with proxy support
- Rate-limited API to prevent abuse
- Helmet, CORS, compression — production-ready out of the box

---

## Quick Start

### Option 1 — Node.js directly

```bash
git clone https://github.com/yourname/netpulse.git
cd netpulse
npm install
cp .env.example .env
npm start
# → http://localhost:3000
```

### Option 2 — Docker

```bash
docker build -t netpulse .
docker run -d -p 3000:3000 --name netpulse netpulse
```

### Option 3 — Docker Compose

```bash
cp .env.example .env
docker compose up -d
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET`  | `/api/ping?seq=N` | RTT probe — returns JSON with `serverTime` |
| `GET`  | `/api/download?bytes=N` | Stream N bytes of random data (max 100 MB) |
| `POST` | `/api/upload` | Receive binary body, return byte count + timing |
| `GET`  | `/api/ip` | Return client's public IP |
| `GET`  | `/api/info` | Server version, Node version, uptime |
| `GET`  | `/health` | `{ status: "ok" }` for health checks |

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `TRUST_PROXY` | `0` | Set `1` behind nginx/Cloudflare for correct IPs |
| `ALLOWED_ORIGINS` | *(open)* | Comma-separated CORS origins |
| `NODE_ENV` | `production` | Node environment |

---

## Nginx Reverse Proxy

See `nginx.conf` for a ready-to-use config with:
- HTTPS redirect
- Disabled request/response buffering on test endpoints (critical for accuracy)
- Certbot SSL integration

```bash
sudo cp nginx.conf /etc/nginx/sites-available/netpulse
sudo ln -s /etc/nginx/sites-available/netpulse /etc/nginx/sites-enabled/
# Edit the domain name, then:
sudo certbot --nginx -d speedtest.example.com
sudo nginx -t && sudo systemctl reload nginx
```

---

## Deploy to Render / Railway / Fly.io

- Set `PORT` env var to what the platform assigns (Render/Railway auto-inject it)
- Set `TRUST_PROXY=1` since these platforms proxy all traffic
- Use the included `Dockerfile` for container-based platforms

---

## License

MIT — do whatever you want with it.
