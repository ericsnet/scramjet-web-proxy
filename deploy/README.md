# Deployment examples

Estos archivos son plantillas genéricas. Ajusta rutas, usuario, dominio y
puertos antes de usarlas.

## Docker Compose (recomendado para el repo)

El `docker-compose.yml` de la raíz levanta la app y **Caddy** con HTTPS
automático:

```bash
cp .env.example .env
# edita DOMAIN=tu-dominio.com
mkdir -p data backups
chown -R 1000:1000 data backups

# crea los usuarios iniciales (solo la primera vez)
docker compose run --rm -e PROXY_INITIAL_USERS='{"admin":{"role":"admin","password":"CAMBIAME-1234"}}' \
  proxy node --input-type=module -e 'await import("./auth.js")'

docker compose up -d
```

La app escucha en `3030` dentro de la red de Docker; Caddy publica 80/443 y
reenvía `/wisp/` con WebSocket.

## systemd + Apache

- `webproxy.service`: unidad systemd para `/opt/web-proxy` y usuario `proxy`.
- `apache-webproxy.conf`: reverse proxy HTTPS/WebSocket en el puerto local 8082.

```bash
sudo useradd --system --home /opt/web-proxy --shell /usr/sbin/nologin proxy
sudo mkdir -p /opt/web-proxy
sudo chown -R proxy:proxy /opt/web-proxy
# copia el proyecto en /opt/web-proxy y ejecuta npm install como proxy
sudo cp deploy/webproxy.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now webproxy
```

Para Apache:

```bash
sudo cp deploy/apache-webproxy.conf /etc/apache2/sites-available/webproxy.conf
sudo cp public/error-503.html /var/www/html/webproxy-503.html
sudo a2ensite webproxy
sudo apache2ctl configtest
sudo systemctl reload apache2
```

`apache-webproxy.conf` usa esa página local como `ErrorDocument 503`, de modo
que si la app Node se reinicia se ve una pantalla de “Servicio no disponible”
con reconexión automática en lugar del 503 genérico de Apache.

Como la petición real pasa por HAProxy antes de llegar a Node, HAProxy también
necesita su propia página de error. Genera el archivo a partir del HTML y
recarga HAProxy:

```bash
sudo mkdir -p /etc/haproxy/errors
{
  printf 'HTTP/1.0 503 Service Unavailable\r\nCache-Control: no-store, no-cache, must-revalidate\r\nConnection: close\r\nContent-Type: text/html; charset=utf-8\r\nRetry-After: 5\r\n\r\n'
  cat public/error-503.html
} | sudo tee /etc/haproxy/errors/503.http >/dev/null
sudo chmod 644 /etc/haproxy/errors/503.http
sudo haproxy -c -f /etc/haproxy/haproxy.cfg
sudo systemctl reload haproxy
```

`haproxy-webproxy.cfg` ya incluye `errorfile 503 /etc/haproxy/errors/503.http`
en el frontend `web`, y comprueba `/healthz` cada 2 s (2 fallos para marcar el
backend como caído). Así, si Node deja de responder, HAProxy sirve la pantalla
personalizada en unos segundos en vez de esperar a un timeout largo.

El proxy debe publicarse por HTTPS (reverse proxy con TLS, Tailscale Funnel,
Cloudflare Tunnel, etc.). Los service workers solo funcionan en HTTPS o
`localhost`.

## Almacenamiento NFS y caídas del NAS

En producción los datos viven en el NAS y la Pi los monta por NFS. Un montaje
`hard` con `timeo=600` puede dejar una petición bloqueada hasta 180 s si el NAS
desaparece. Para que la web responda rápido se usan estas opciones:

```fstab
192.168.1.250:/srv/webproxy-data /srv/webproxy-data nfs4 vers=4.2,soft,timeo=20,retrans=2,_netdev,nofail,x-systemd.mount-timeout=15s 0 0
```

`soft,timeo=20,retrans=2` limita cada operación a unos 6 s. Es un compromiso:
si el NAS se cae en mitad de una escritura, la operación falla con EIO en vez
de esperar indefinidamente. La copia local y el vigilante están pensados para
ese caso.

`webproxy-storage-watch`:

- comprueba el NAS por TCP cada 10 s y no usa `mountpoint`/`stat` sobre el NFS
  (podrían quedarse en estado D);
- lanza `umount -l` en segundo plano, sin esperar nunca a que termine;
- para el servicio con un timeout corto (`WEBPROXY_WATCH_STOP_TIMEOUT`, 8 s)
  y lo arranca sobre la copia local `/home/eric/webproxy-offline/data`;
- el bucle exterior envuelve cada comprobación en `timeout` (45 s), de modo
  que un comando atascado no puede dejar el vigilante muerto para siempre.

Instalación:

```bash
sudo install -m 755 deploy/webproxy-storage-watch /usr/local/sbin/
sudo install -m 644 deploy/webproxy-storage-watch.default /etc/default/webproxy-storage-watch
sudo cp deploy/webproxy-storage-watch.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now webproxy-storage-watch
```

La app también hace una sonda TCP rápida a `WEBPROXY_NAS_HOST:2049`. Si el
enlace `data` apunta al NAS y la sonda falla, `sharedDataReady()` devuelve
mantenimiento al instante sin tocar el NFS. Añade esto a la unidad de la app:

```ini
Environment=WEBPROXY_NAS_HOST=192.168.1.250
Environment=WEBPROXY_NAS_PORT=2049
TimeoutStopSec=8
```

## Reparto Pi + PC

Arquitectura usada en producción:

- La Pi mantiene la URL pública, Apache, HAProxy, la aplicación y el Wisp principal.
- El PC guarda todos los datos (`/srv/webproxy-data`) por NFS y ejecuta un Wisp secundario en el puerto 3031.
- HAProxy manda `/wisp/` a la Pi y, si se supera el umbral, al PC. El Wisp del PC arranca con peso 0 y el autoscale lo activa.

Pasos:

1. En el PC: `nfs-kernel-server`, exportar `/srv/webproxy-data` solo a la IP de la Pi, Node 22 y `wisp-worker.service`.
2. En la Pi: montar `/srv/webproxy-data` por NFS (ver “Almacenamiento NFS y caídas del NAS”) y apuntar `data` y `backups` allí. El servicio usa `WEBPROXY_REQUIRE_SHARED_DATA=1` para no escribir en la microSD si falta el montaje.
3. Instalar `haproxy-webproxy.cfg` como `/etc/haproxy/haproxy.cfg`.
4. Instalar `webproxy-autoscale` y su timer.
5. Ajustar `AUTOSCALE_HIGH` y `AUTOSCALE_LOW` según el uso real.

El Wisp del PC comparte el secreto de tokens desde `data/wisp-secret`. Los tokens viajan en una cookie HttpOnly con alcance `/wisp/`.

## Isla con Glisse

La isla usa [Glisse](https://glisse.kelvinzhang.com/) como capa de cristal. React y Glisse se cargan en el navegador solo cuando aparece la primera isla; el servidor no necesita React.

El bundle ya está incluido en `public/island/glisse-glass.js` y `public/island/glisse-glass.css`. Si cambias `tools/glisse-island.js` o actualizas Glisse, regénéralo:

```bash
npm install
npm run build:island
```

Los elementos que deben refractarse se marcan con `data-glisse-backdrop`: el topbar, el `main` de la página y el iframe del juego. La isla se monta encima como una capa Glisse y el contenido de dynaura queda por encima.
