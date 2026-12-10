#!/usr/bin/env bash
# Reintenta crear la máquina gratis de Oracle para WhatsApp (spec 060) hasta que haya capacidad.
#
# En regiones pequeñas, como Bogotá, Oracle responde a menudo «Out of host capacity» al crear la máquina Ampere. Este
# script repite el «Apply» del stack de Resource Manager (el formulario guardado con «Save as stack», ver GUIA.md)
# cada pocos minutos. Cuando la máquina queda creada, avisa por ntfy con su IP pública y termina. Si el error es
# otro, avisa y termina también.
#
# Oracle frena la cuenta si se le pide demasiado («TooManyRequests»): cada vez que pasa, el script espera 3 minutos
# más entre intentos (hasta 25), y cuando un intento se lanza bien, 1 minuto menos (nunca menos de INTERVALO). El
# resultado de cada intento se consulta cada 45 segundos.
#
# Necesita la herramienta de Oracle (brew install oci-cli) con su llave de API en ~/.oci/config.
#
#   infra/whatsapp/reintentar-oracle.sh                    usa el stack «agenda360-whatsapp»
#   infra/whatsapp/reintentar-oracle.sh <OCID del stack>
#
# Variables opcionales: NTFY_TOPIC (si no está, la del .env del backend), NTFY_SERVER (https://ntfy.sh), INTERVALO
# (segundos entre intentos, 600) y NOMBRE (de la máquina y del stack, agenda360-whatsapp).
set -uo pipefail

NOMBRE="${NOMBRE:-agenda360-whatsapp}"
INTERVALO="${INTERVALO:-600}"
MAXIMO=1500
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
if [ -z "${NTFY_TOPIC:-}" ] && [ -f "$RAIZ/.env" ]; then
  NTFY_TOPIC="$(grep -E '^NTFY_TOPIC=' "$RAIZ/.env" | tail -1 | cut -d= -f2- | tr -d "\"' ")"
fi
NTFY_SERVER="${NTFY_SERVER:-https://ntfy.sh}"
ERRORES="$(mktemp)"
trap 'rm -f "$ERRORES"' EXIT

registrar() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

# avisar <título> <mensaje> <prioridad>: al registro y, con NTFY_TOPIC, al celular.
avisar() {
  registrar "$1: $2"
  [ -n "${NTFY_TOPIC:-}" ] || return 0
  local mensaje
  mensaje="$(printf '%s' "$2" | tr -d '"\\' | tr '\n' ' ')"
  curl -s -m 10 -o /dev/null -H "Content-Type: application/json" \
    -d "{\"topic\":\"$NTFY_TOPIC\",\"title\":\"$1\",\"message\":\"$mensaje\",\"priority\":$3,\"tags\":[\"computer\"]}" \
    "${NTFY_SERVER%/}/" || registrar "No se pudo enviar el aviso a ntfy"
}

# oci_valor <argumentos de oci…>: el resultado de --query en texto, o vacío si no hay.
oci_valor() {
  local valor
  valor="$(oci "$@" --raw-output 2>>"$ERRORES")" || return 0
  case "$valor" in "" | null | "Query returned empty result"*) ;; *) printf '%s' "$valor" ;; esac
}

TENANCY="$(awk -F= '/^tenancy[[:space:]]*=/ { gsub(/[[:space:]]/, "", $2); print $2; exit }' "$HOME/.oci/config" 2>/dev/null)"
if [ -z "$TENANCY" ]; then
  echo "Falta ~/.oci/config: configura antes la herramienta de Oracle (ver GUIA.md)."
  exit 1
fi

STACK_ID="${1:-$(oci_valor resource-manager stack list --compartment-id "$TENANCY" --display-name "$NOMBRE" --query 'data[0].id')}"
if [[ "$STACK_ID" != ocid1.ormstack.* ]]; then
  echo "No encontré el stack «$NOMBRE» en Resource Manager. Pásame su OCID como argumento."
  exit 1
fi

# ip_publica: la IP pública de la máquina si ya está encendida; vacío si no.
ip_publica() {
  local instancia
  instancia="$(oci_valor compute instance list --compartment-id "$TENANCY" --display-name "$NOMBRE" --lifecycle-state RUNNING --query 'data[0].id')"
  [[ "$instancia" == ocid1.instance.* ]] || return 0
  oci_valor compute instance list-vnics --instance-id "$instancia" --query 'data[0]."public-ip"'
}

if [ -n "$(ip_publica)" ]; then
  registrar "La máquina «$NOMBRE» ya existe y está encendida: no hay nada que reintentar."
  exit 0
fi

avisar "Oracle: reintentando la máquina de WhatsApp" "Cada $((INTERVALO / 60)) minutos, hasta que haya capacidad." 2
intento=0
espera="$INTERVALO"
while true; do
  intento=$((intento + 1))
  : >"$ERRORES"
  # Si un intento anterior la creó sin que se pudiera leer su resultado, el «Apply» siguiente no cambia nada y
  # termina en SUCCEEDED: ahí se avisa.
  job="$(oci_valor resource-manager job create-apply-job --stack-id "$STACK_ID" --execution-plan-strategy AUTO_APPROVED --query 'data.id')"
  if [[ "$job" != ocid1.ormjob.* ]]; then
    registrar "Intento $intento: no se pudo lanzar ($(grep -oE '"(code|message)": "[^"]*"' "$ERRORES" | tr '\n' ' ' | head -c 300))"
    # Oracle frena la cuenta si se le pide demasiado: se espera más entre intentos.
    if grep -q TooManyRequests "$ERRORES"; then
      espera=$((espera + 180))
      [ "$espera" -gt "$MAXIMO" ] && espera="$MAXIMO"
      registrar "Próximo intento en unos $((espera / 60)) minutos"
    fi
  else
    [ "$espera" -gt "$INTERVALO" ] && espera=$((espera - 60))
    # Hasta 20 minutos para que termine (lo normal es uno o dos).
    estado=""
    for _ in $(seq 27); do
      sleep 45
      estado="$(oci_valor resource-manager job get --job-id "$job" --query 'data."lifecycle-state"')"
      case "$estado" in SUCCEEDED | FAILED | CANCELED) break ;; esac
    done
    case "$estado" in
      SUCCEEDED)
        ip="$(ip_publica)"
        avisar "Oracle: la máquina de WhatsApp está lista" "IP pública: ${ip:-todavía sin IP}. Sigue con la guía de WhatsApp." 4
        exit 0
        ;;
      FAILED)
        errores="$(oci_valor resource-manager job get-job-logs --job-id "$job" --all --level-greater-than-or-equal-to ERROR --query 'data[].message')"
        if grep -qiE 'out of (host )?capacity|TooManyRequests|429' <<<"$errores"; then
          registrar "Intento $intento: Oracle todavía no tiene capacidad"
        else
          avisar "Oracle: el reintento se detuvo" "El último intento falló por otra razón: $(printf '%s' "$errores" | head -c 200)" 4
          exit 1
        fi
        ;;
      *)
        registrar "Intento $intento: el job quedó en «${estado:-sin estado}»"
        ;;
    esac
  fi
  sleep $((espera + RANDOM % 60))
done
