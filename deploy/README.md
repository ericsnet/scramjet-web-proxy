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
en el backend `app`.

El proxy debe publicarse por HTTPS (reverse proxy con TLS, Tailscale Funnel,
Cloudflare Tunnel, etc.). Los service workers solo funcionan en HTTPS o
`localhost`.

## Reparto Pi + PC

Arquitectura usada en producción:

- La Pi mantiene la URL pública, Apache, HAProxy, la aplicación y el Wisp principal.
- El PC guarda todos los datos (`/srv/webproxy-data`) por NFS y ejecuta un Wisp secundario en el puerto 3031.
- HAProxy manda `/wisp/` a la Pi y, si se supera el umbral, al PC. El Wisp del PC arranca con peso 0 y el autoscale lo activa.

Pasos:

1. En el PC: `nfs-kernel-server`, exportar `/srv/webproxy-data` solo a la IP de la Pi, Node 22 y `wisp-worker.service`.
2. En la Pi: montar `/srv/webproxy-data` por NFS y apuntar `data` y `backups` allí. El servicio usa `WEBPROXY_REQUIRE_SHARED_DATA=1` para no escribir en la microSD si falta el montaje.
3. Instalar `haproxy-webproxy.cfg` como `/etc/haproxy/haproxy.cfg`.
4. Instalar `webproxy-autoscale` y su timer.
5. Ajustar `AUTOSCALE_HIGH` y `AUTOSCALE_LOW` según el uso real.

El Wisp del PC comparte el secreto de tokens desde `data/wisp-secret`. Los tokens viajan en una cookie HttpOnly con alcance `/wisp/`.
