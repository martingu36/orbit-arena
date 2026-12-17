# Despliegue en producción (VPS)

Orbit Arena se despliega en un VPS Ubuntu 24.04 (p. ej. Contabo) y se actualiza solo con cada push a `main`.

```
Navegador ──HTTPS──▶ tudominio.com      ─▶ Nginx sirve client/dist
          ──WSS────▶ api.tudominio.com  ─▶ Nginx ─▶ Node (Colyseus, 127.0.0.1:2567, servicio systemd)

push a main ─▶ GitHub Actions: build + tests ─▶ SSH al VPS ─▶ deploy/deploy.sh
```

| Fichero | Qué es |
|---|---|
| `deploy/setup-vps.sh` | Preparación inicial del VPS (una sola vez). |
| `deploy/deploy.sh` | Actualiza desde GitHub, compila y reinicia. Lo llama GitHub Actions. |
| `deploy/orbit-arena.service` | Servicio systemd del servidor de juego. |
| `deploy/nginx.conf.template` | Nginx: cliente estático + proxy WebSocket. |
| `deploy/orbit-arena.env.example` | Plantilla de configuración (puerto, bots, URL pública). |
| `.github/workflows/deploy.yml` | Tests y despliegue automático. |

## 1. Requisitos

1. **VPS** con Ubuntu 24.04 y acceso SSH como root.
2. **Dominio** con dos registros DNS `A` apuntando a la IP del VPS:
   - `tudominio.com` (el juego)
   - `api.tudominio.com` (el servidor de juego)

   Espera a que resuelvan (`ping api.tudominio.com`) antes del paso 3: certbot necesita que el DNS ya apunte al VPS.
3. El código a desplegar debe estar en la rama **`main`** de GitHub.

## 2. Acceso al repositorio desde el VPS

- **Repositorio público:** usa la URL `https://github.com/martingu36/orbit-arena.git` y salta este paso.
- **Repositorio privado:** usa una *deploy key* (solo lectura):
  1. En el VPS, como root: `adduser --disabled-password --gecos "" deploy` y luego
     `sudo -u deploy ssh-keygen -t ed25519 -N "" -f /home/deploy/.ssh/id_ed25519`
  2. Copia el contenido de `/home/deploy/.ssh/id_ed25519.pub` en GitHub → repositorio → *Settings → Deploy keys → Add deploy key* (sin permiso de escritura).
  3. Usa la URL `git@github.com:martingu36/orbit-arena.git` en el paso 3.

## 3. Preparar el VPS (una vez)

Como root en el VPS:

```bash
curl -fsSLO https://raw.githubusercontent.com/martingu36/orbit-arena/main/deploy/setup-vps.sh
sudo bash setup-vps.sh tudominio.com api.tudominio.com <url-del-repo> tu@correo.com
```

> Si el repo es privado, `raw.githubusercontent.com` no servirá el script: cópialo con `scp deploy/setup-vps.sh root@IP:` desde tu PC.

El script instala Node 24, git, Nginx, certbot y el firewall, crea el usuario `deploy`, clona el repo en `/opt/orbit-arena`, instala el servicio y Nginx, obtiene los certificados HTTPS y hace el primer despliegue. Se puede volver a ejecutar sin romper nada si algo falla a medias.

Comprueba:

- `https://api.tudominio.com/health` → `{"ok":true,...}`
- `https://tudominio.com` → el juego

**Recomendado después:** entra como `ssh deploy@IP` para comprobar el acceso; luego, en `/etc/ssh/sshd_config`, pon `PasswordAuthentication no` y `PermitRootLogin no`, y ejecuta `systemctl restart ssh`.

## 4. Configuración

Toda la configuración de producción está en `/etc/orbit-arena/orbit-arena.env`, fuera del repo, así que los despliegues no la tocan:

```bash
PORT=2567
ORBIT_BOT_FILL=0                          # bots desactivados
VITE_SERVER_URL=wss://api.tudominio.com   # se incrusta en el cliente al compilar
```

- **Activar los bots:** cambia a `ORBIT_BOT_FILL=1` (o borra la línea) y ejecuta `sudo systemctl restart orbit-arena`.
- **Cambiar `VITE_SERVER_URL`:** requiere recompilar el cliente: `sudo -u deploy bash /opt/orbit-arena/deploy/deploy.sh`.

## 5. Despliegue automático desde GitHub

1. **Clave SSH para GitHub Actions.** En tu PC:
   ```bash
   ssh-keygen -t ed25519 -N "" -C "github-actions" -f gh-deploy
   ```
   Añade el contenido de `gh-deploy.pub` como nueva línea en `/home/deploy/.ssh/authorized_keys` del VPS.

2. **Secretos del repositorio.** En GitHub → *Settings → Secrets and variables → Actions → New repository secret*:

   | Secreto | Valor |
   |---|---|
   | `VPS_HOST` | IP del VPS |
   | `VPS_USER` | `deploy` |
   | `VPS_SSH_KEY` | contenido completo de `gh-deploy` (clave **privada**) |
   | `VPS_PORT` | *(opcional)* puerto SSH si no es 22 |
   | `VPS_FINGERPRINT` | *(opcional, recomendado)* huella del VPS: `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` en el VPS, solo la parte `SHA256:...` |

   Después borra `gh-deploy` y `gh-deploy.pub` de tu PC.

3. **Funcionamiento:** en cada push a `main`, el job `test` compila y ejecuta los tests unitarios y los bots QA. Solo si todo pasa, el job `deploy` entra por SSH y ejecuta `deploy/deploy.sh`, que:
   1. trae `origin/main`;
   2. instala dependencias y compila;
   3. reinicia el servicio;
   4. comprueba `/health`.

   Si el servidor no responde, el job falla y muestra los últimos logs.

   También puedes lanzarlo a mano: *Actions → Test & Deploy → Run workflow*.

## 6. Operación diaria

| Para… | Comando (en el VPS) |
|---|---|
| Ver logs en directo | `journalctl -u orbit-arena -f` |
| Estado del servidor | `systemctl status orbit-arena` |
| Reiniciar | `sudo systemctl restart orbit-arena` |
| Desplegar a mano | `bash /opt/orbit-arena/deploy/deploy.sh` (como `deploy`) |
| Volver a una versión anterior | `cd /opt/orbit-arena && git reset --hard <commit> && bash deploy/deploy.sh --no-pull` |

**Avisos:**

- **Reinicios:** cada despliegue reinicia el servidor y las partidas en curso se cortan, porque las salas viven en memoria. Despliega en horas tranquilas.
- **Cambios manuales:** `deploy.sh` hace `git reset --hard`, así que se pierde cualquier cambio hecho a mano dentro de `/opt/orbit-arena`. La configuración va siempre en `/etc/orbit-arena/orbit-arena.env`.
- **Certificados:** HTTPS se renueva solo (lo hace el temporizador de certbot).
