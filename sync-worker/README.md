# Sync-Server für My English

Kleiner Cloudflare Worker (kostenloser Plan), der pro Sync-Code einen verschlüsselten Datenblock speichert. Die App verschlüsselt alles im Browser (AES-GCM, Schlüssel aus dem Sync-Code); der Server kennt weder den Code noch die Lerndaten.

Einrichtung (einmalig):

```bash
cd sync-worker
npx wrangler login
npx wrangler kv namespace create STORE --binding STORE --update-config
npx wrangler deploy
```

Die angezeigte Worker-Adresse als `VITE_SYNC_URL` in `../.env.production` eintragen und die App neu veröffentlichen (`npm run deploy`).
