# Guía: el servidor de WhatsApp de Agenda360

Los recordatorios por WhatsApp (spec 060) salen de un número aparte, con Evolution API, en una máquina gratis de
Oracle Cloud. Esta guía la deja lista de principio a fin. Se hace una sola vez, en una o dos horas.

Necesitas:
- un celular con un número aparte, nunca el tuyo personal, con **WhatsApp Business** instalado;
- tu Mac, con la carpeta `agenda-backend`;
- el acceso a GitHub (los secretos del repositorio) y a la consola de AWS (las variables de Lambda);
- un dominio propio para `wa.tudominio.com`. Si no tienes uno, sirve `sslip.io` (paso 5).

Los comandos van tal cual, sin comentarios. Donde dice `IP`, `wa.tudominio.com` o `5939XXXXXXXX`, pon los tuyos.

Antes del paso 6 tienen que estar publicados la migración 064 y el código de la spec 060: sin ellos, la API no
recibe los mensajes del número.

## 1. La cuenta de Oracle Cloud

1. Entra a <https://www.oracle.com/cloud/free/> y crea la cuenta («Start for free»).
2. Elige la **región de origen** con cuidado: no se puede cambiar, y lo gratis sólo funciona ahí. Toma una cercana,
   por ejemplo Bogotá, Santiago o São Paulo.
3. Oracle pide una tarjeta sólo para comprobar que eres una persona. No cobra mientras uses lo «Always Free».
   **No pases la cuenta a «Pay As You Go»**.

## 2. La máquina

1. En tu Mac, crea la llave para entrar a la máquina:

   ```
   ssh-keygen -t ed25519 -f ~/.ssh/oracle-agenda360 -N ""
   cat ~/.ssh/oracle-agenda360.pub
   ```

2. En la consola de Oracle: **Compute → Instances → Create instance**.
   - Nombre: `agenda360-whatsapp`.
   - Image: **Canonical Ubuntu 24.04** (la de `aarch64`).
   - Shape: **Ampere → VM.Standard.A1.Flex**, con **1 OCPU y 3 GB** de memoria. Así la memoria pasa del 20 % de uso
     y Oracle no la da por abandonada.
   - Networking: la red que crea por defecto, con **«Assign a public IPv4 address»** marcado. Si el interruptor no
     se deja encender porque la subred todavía no existe, sigue igual: al crearla con el stack queda con IP pública.
   - SSH keys: «Paste public keys», con lo que mostró el `cat` de arriba.
   - **Create**. Si dice «Out of capacity», mira «Si Oracle no tiene capacidad», aquí abajo.
3. Cuando esté «Running», anota su **Public IP address**.

### Si Oracle no tiene capacidad

En regiones con una sola zona, como Bogotá, es común que la máquina Ampere no salga a la primera («Out of host
capacity»). No pulses **Create** muchas veces seguidas: Oracle frena la cuenta un rato («Too many requests»).

1. En el formulario, pulsa **Save as stack** con el nombre `agenda360-whatsapp`. El primer «Apply» crea la red,
   aunque la máquina falle.
2. Para reintentar a mano: **Resource Manager → Stacks → agenda360-whatsapp → Apply**, una vez cada hora o dos.
3. Para que se reintente solo, configura la herramienta de Oracle en tu Mac una vez:
   - `brew install oci-cli`;
   - una llave de API en `~/.oci/` (`openssl genrsa` y `openssl rsa -pubout`), subida en **tu perfil → Tokens and
     keys → API keys → Add API key → Paste a public key**;
   - `~/.oci/config` con lo que muestra Oracle en «Configuration file preview», cambiando `key_file` por la ruta de
     la llave.

   Después, desde agenda-backend:

   ```
   infra/whatsapp/reintentar-oracle.sh
   ```

   Lanza el «Apply» cada 5 minutos y, cuando la máquina sale, avisa por ntfy (el `NTFY_TOPIC` del `.env`) con su IP
   y termina. Si el error es otro, avisa y termina también. La Mac tiene que estar despierta mientras tanto.
4. Abre los puertos 80 y 443: en la instancia, **Subnet → Security Lists → Default Security List → Add Ingress
   Rules**. Agrega dos reglas, con Source CIDR `0.0.0.0/0`, IP Protocol `TCP` y Destination Port Range `80` en una
   y `443` en la otra.

## 3. Entrar a la máquina, abrir sus puertos e instalar Docker

Desde tu Mac:

```
ssh -i ~/.ssh/oracle-agenda360 ubuntu@IP
```

Ya dentro de la máquina:

```
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit
```

Vuelve a entrar (así toma el permiso de Docker) y comprueba:

```
ssh -i ~/.ssh/oracle-agenda360 ubuntu@IP
docker run --rm hello-world
exit
```

## 4. Copiar la carpeta y crear las claves

Desde tu Mac, en la carpeta `agenda-backend`:

```
scp -i ~/.ssh/oracle-agenda360 -r infra/whatsapp ubuntu@IP:~/whatsapp
ssh -i ~/.ssh/oracle-agenda360 ubuntu@IP
```

En la máquina:

```
cd ~/whatsapp
cp .env.example .env
sed -i "s/^AUTHENTICATION_API_KEY=.*/AUTHENTICATION_API_KEY=$(openssl rand -hex 32)/" .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 32)/" .env
chmod 600 .env
cat .env
```

Guarda el valor de `AUTHENTICATION_API_KEY` en tu gestor de contraseñas: es la **clave global**. Sólo sirve para
crear la instancia y entrar a `/manager`, y no sale de esta máquina ni de tu gestor.

## 5. El dominio y el arranque

**Con dominio propio (recomendado):** en el DNS de tu dominio, crea un registro **A** con el nombre `wa` y la IP de
la máquina. Espera unos minutos y, en la máquina:

```
sed -i "s/^WHATSAPP_DOMAIN=.*/WHATSAPP_DOMAIN=wa.tudominio.com/" .env
```

**Sin dominio:** usa la IP con guiones y `.sslip.io`. Por ejemplo, para la IP `158.101.20.30`:

```
sed -i "s/^WHATSAPP_DOMAIN=.*/WHATSAPP_DOMAIN=158-101-20-30.sslip.io/" .env
```

Arranca todo y comprueba:

```
docker compose up -d
docker compose ps
source .env
curl -s https://$WHATSAPP_DOMAIN/
```

Tienen que verse los cuatro servicios «running», y el `curl` debe responder con un JSON que dice «Welcome to the
Evolution API». La primera vez Caddy tarda un minuto en sacar el certificado.

## 6. Crear la instancia

Necesitas la dirección de la API de Agenda360: la misma de `API_URL` en Vercel (la Function URL de Lambda, sin
`/api` al final). Compruébala:

```
API_AGENDA=https://xxxxxxxx.lambda-url.us-west-2.on.aws
curl -s $API_AGENDA/api/health
```

Crea la clave del webhook y la instancia, en la máquina y dentro de `~/whatsapp`:

```
source .env
WEBHOOK_SECRET=$(openssl rand -hex 32)
echo $WEBHOOK_SECRET
curl -s -X POST "https://$WHATSAPP_DOMAIN/instance/create" \
  -H "apikey: $AUTHENTICATION_API_KEY" \
  -H "Content-Type: application/json" \
  --data @- <<JSON
{
  "instanceName": "agenda360",
  "integration": "WHATSAPP-BAILEYS",
  "qrcode": true,
  "rejectCall": true,
  "msgCall": "Este número sólo envía recordatorios de citas y no recibe llamadas. Para hablar con tu consultorio, usa su teléfono.",
  "groupsIgnore": true,
  "alwaysOnline": false,
  "readMessages": false,
  "readStatus": false,
  "syncFullHistory": false,
  "webhook": {
    "enabled": true,
    "url": "$API_AGENDA/api/whatsapp/webhook",
    "byEvents": false,
    "base64": false,
    "headers": { "x-webhook-secret": "$WEBHOOK_SECRET" },
    "events": ["MESSAGES_UPSERT"]
  }
}
JSON
```

De la respuesta, guarda en tu gestor de contraseñas:
- el valor de `hash`: es el **token de la instancia**, que va en GitHub y en Lambda (paso 8);
- el `WEBHOOK_SECRET` que mostró el `echo`: va sólo en Lambda.

## 7. Vincular el número

1. En el navegador, abre `https://wa.tudominio.com/manager` (o tu dirección de `sslip.io`).
2. Entra con la dirección del servidor y la **clave global** del paso 4.
3. Abre la instancia `agenda360` y toca «Conectar»: aparece el QR.
4. En el celular del número aparte: **WhatsApp Business → Ajustes → Dispositivos vinculados → Vincular un
   dispositivo**, y escanea el QR.

Si el QR no aparece, pide un código de vinculación. Pon el número con el código del país y sin el `+`:

```
curl -s "https://$WHATSAPP_DOMAIN/instance/connect/agenda360?number=5939XXXXXXXX" -H "apikey: $AUTHENTICATION_API_KEY"
```

En el celular, en «Vincular un dispositivo», toca **«Vincular con el número de teléfono»** y escribe el código
(`pairingCode`).

Comprueba que quedó conectado. Debe decir `"state":"open"`:

```
curl -s "https://$WHATSAPP_DOMAIN/instance/connectionState/agenda360" -H "apikey: $AUTHENTICATION_API_KEY"
```

## 8. Las claves en GitHub y en Lambda

**GitHub** (el repositorio `agenda-backend` → Settings → Secrets and variables → Actions → **Secrets**):

| Secreto | Valor |
|---|---|
| `EVOLUTION_API_URL` | `https://wa.tudominio.com` (o tu dirección de `sslip.io`) |
| `EVOLUTION_API_KEY` | el `hash` del paso 6 (nunca la clave global) |
| `EVOLUTION_INSTANCE` | `agenda360` |

Opcionales, en la pestaña **Variables**: `WHATSAPP_PER_RUN` (por defecto 12 por pasada) y `WHATSAPP_DAILY_LIMIT`
(por defecto 150 al día).

**Lambda** (consola de AWS → Lambda → la función de la API → Configuration → Environment variables): las mismas
tres, más `WHATSAPP_WEBHOOK_SECRET` con el valor del `echo` del paso 6. Si cambiaste el tope del día, pon también
`WHATSAPP_DAILY_LIMIT`: así el panel muestra el mismo.

## 9. La prueba

1. En GitHub, **Actions → el cron → Run workflow**. Al terminar, llega por ntfy «Agenda360: WhatsApp conectado».
2. En `/admin` → **Configuración → WhatsApp** debe decir «Conectado», con el número y la hora de la comprobación.
3. Habilita un negocio de prueba en su ficha (`/admin` → Negocios → el negocio → **Ajustes → Recordatorios por
   WhatsApp**). Su página de reservas muestra la casilla «Recordarme la cita por WhatsApp».
4. Desde otro celular, escribe «hola» al número: llega la respuesta automática.
5. Escribe «BAJA»: llega la confirmación de la baja.

## 10. Si algo pasa

**Ver qué hace el servidor:**

```
cd ~/whatsapp
docker compose ps
docker compose logs --tail 100 evolution
docker compose restart evolution
```

**El número se desconecta** (llega «WhatsApp desconectado» por ntfy): mientras tanto, los recordatorios salen sólo
por email. Entra a `/manager` y vuelve a vincularlo (paso 7). Si el servidor no responde, entra por SSH y mira
`docker compose ps`.

**WhatsApp bloquea el número, o quieres cambiarlo:** cierra la sesión y borra la instancia. Después repite los
pasos 6 y 7 con el número nuevo y cambia `EVOLUTION_API_KEY` (el `hash` nuevo) en GitHub y en Lambda. Los pacientes
que aceptaron siguen aceptando, y la página de reservas muestra el número nuevo después del siguiente cron.

```
source .env
curl -s -X DELETE "https://$WHATSAPP_DOMAIN/instance/logout/agenda360" -H "apikey: $AUTHENTICATION_API_KEY"
curl -s -X DELETE "https://$WHATSAPP_DOMAIN/instance/delete/agenda360" -H "apikey: $AUTHENTICATION_API_KEY"
```

**Oracle recupera la máquina** (te avisa por email antes): crea otra con los pasos 2 a 7. En el servidor sólo está
la sesión del número, nunca datos de pacientes. Con dominio propio, basta con cambiar la IP del registro A. Con
`sslip.io`, cambia también `EVOLUTION_API_URL` en GitHub y en Lambda. Si Oracle no da capacidad A1, la alternativa
es un servidor de pago pequeño (Hetzner o DigitalOcean, unos USD 4–6 al mes), con los mismos pasos desde el 3.

**Actualizar Evolution:** cambia la etiqueta de la imagen en `docker-compose.yml` (hoy `v2.3.8`) y, en la máquina:

```
cd ~/whatsapp
docker compose pull
docker compose up -d
```

No pases a la 2.4: pide una licencia y, sin ella, deja de responder.
