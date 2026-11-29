#!/usr/bin/env bash
set -u

SOCK="${AUTOSCALE_SOCK:-/run/haproxy/admin.sock}"
STATE="${AUTOSCALE_STATE:-/run/webproxy-autoscale.state}"
HIGH="${AUTOSCALE_HIGH:-100}"
LOW="${AUTOSCALE_LOW:-25}"
UP_SAMPLES="${AUTOSCALE_UP_SAMPLES:-3}"
DOWN_SAMPLES="${AUTOSCALE_DOWN_SAMPLES:-18}"

[ -S "$SOCK" ] || exit 0
command -v socat >/dev/null 2>&1 || exit 0

STAT="$(echo 'show stat' | socat stdio "$SOCK" 2>/dev/null)" || exit 0
PI_SCUR="$(awk -F, '$1=="wisp" && $2=="pi" {print $5; exit}' <<<"$STAT")"
PC_LINE="$(awk -F, '$1=="wisp" && $2=="pc" {print $18","$19; exit}' <<<"$STAT")"
PC_STATUS="${PC_LINE%%,*}"
PC_WEIGHT="${PC_LINE##*,}"
PI_SCUR="${PI_SCUR:-0}"
PC_WEIGHT="${PC_WEIGHT:-0}"

MODE="off"
UP=0
DOWN=0
if [ -f "$STATE" ]; then
	# shellcheck disable=SC1090
	. "$STATE"
fi

if [ "$PC_STATUS" != "UP" ]; then
	if [ "$MODE" = "on" ]; then
		echo "set server wisp/pc weight 0" | socat stdio "$SOCK" >/dev/null 2>&1 || true
		logger -t webproxy-autoscale "PC no disponible; peso a 0"
	fi
	MODE="off"
	UP=0
	DOWN=0
elif [ "$MODE" = "off" ] && [ "$PI_SCUR" -ge "$HIGH" ]; then
	UP=$((UP + 1))
	DOWN=0
	if [ "$UP" -ge "$UP_SAMPLES" ]; then
		echo "set server wisp/pc weight 100" | socat stdio "$SOCK" >/dev/null 2>&1 && MODE="on"
		logger -t webproxy-autoscale "Pi con $PI_SCUR conexiones; activo el Wisp del PC"
		UP=0
	fi
elif [ "$MODE" = "on" ] && [ "$PI_SCUR" -le "$LOW" ]; then
	DOWN=$((DOWN + 1))
	UP=0
	if [ "$DOWN" -ge "$DOWN_SAMPLES" ]; then
		echo "set server wisp/pc weight 0" | socat stdio "$SOCK" >/dev/null 2>&1 && MODE="off"
		logger -t webproxy-autoscale "Pi con $PI_SCUR conexiones; duermo el Wisp del PC"
		DOWN=0
	fi
else
	UP=0
	DOWN=0
fi

printf 'MODE=%s\nUP=%s\nDOWN=%s\n' "$MODE" "$UP" "$DOWN" > "$STATE"
