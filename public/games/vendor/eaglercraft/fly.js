(function () {
    "use strict";

    ModAPI.meta.title("Vuelo en singleplayer");
    ModAPI.meta.description("/fly [on|off] para volar en tus mundos singleplayer.");
    ModAPI.meta.version("1.0.0");
    ModAPI.meta.credits("Proxy Web");

    function tell(sender, text) {
        try {
            var ChatComponentText = ModAPI.reflect.getClassById(
                "net.minecraft.util.ChatComponentText"
            );
            sender.addChatMessage(
                ChatComponentText.constructors[0](ModAPI.util.str(text))
            );
        } catch (error) {
            console.error("[fly] No se pudo enviar el mensaje:", error);
        }
    }

    var announced = false;
    ModAPI.addEventListener("update", function () {
        if (announced) return;
        if (!ModAPI.mc || !ModAPI.mc.theWorld || !ModAPI.mc.thePlayer) return;
        announced = true;
        try {
            ModAPI.displayToChat("[Fly] Escribe /fly para volar.");
        } catch (error) {}
    });

    ModAPI.dedicatedServer.appendCode(function (isServerSide) {
        if (!isServerSide) return;

        ModAPI.addEventListener("processcommand", function (event) {
            var raw = String(event.command || "").trim();
            var match = raw.match(/^\/?fly(?:\s+(.*))?$/i);
            if (!match) return;

            var sender = event.sender;
            if (!sender || !sender.capabilities) {
                event.preventDefault = true;
                return;
            }

            var capabilities = sender.capabilities;
            if (capabilities.isCreativeMode) {
                tell(sender, "Ya puedes volar en modo creativo.");
                event.preventDefault = true;
                return;
            }

            var argument = String(match[1] || "").trim().toLowerCase();
            var enable;
            if (!argument) {
                enable = !capabilities.allowFlying;
            } else if (
                argument === "on" ||
                argument === "si" ||
                argument === "true" ||
                argument === "1"
            ) {
                enable = true;
            } else if (
                argument === "off" ||
                argument === "no" ||
                argument === "false" ||
                argument === "0"
            ) {
                enable = false;
            } else {
                tell(sender, "Uso: /fly [on|off]");
                event.preventDefault = true;
                return;
            }

            capabilities.allowFlying = enable ? 1 : 0;
            capabilities.isFlying = enable ? 1 : 0;

            try {
                sender.sendPlayerAbilities();
            } catch (error) {
                console.error("[fly] No se pudieron enviar las habilidades:", error);
            }

            tell(sender, enable ? "Vuelo activado." : "Vuelo desactivado.");
            event.preventDefault = true;
        });
    });
})();
