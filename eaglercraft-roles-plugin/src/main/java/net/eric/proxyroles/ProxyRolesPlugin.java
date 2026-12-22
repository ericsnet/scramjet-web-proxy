package net.eric.proxyroles;

import net.lax1dude.eaglercraft.backend.server.api.attribute.IAttributeKey;
import net.lax1dude.eaglercraft.backend.server.api.attribute.IAttributeManager;
import org.bukkit.ChatColor;
import org.bukkit.command.PluginCommand;
import org.bukkit.entity.Player;
import org.bukkit.permissions.PermissionAttachment;
import org.bukkit.plugin.java.JavaPlugin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

public class ProxyRolesPlugin extends JavaPlugin {
    private static final String[][] HELP_COMMANDS = {
            {"help", "Muestra esta ayuda"},
            {"list", "Lista los jugadores conectados"},
            {"me", "Muestra un mensaje de accion"},
            {"tell", "Envia un mensaje privado"},
            {"msg", "Envia un mensaje privado"},
            {"seed", "Muestra la semilla del mundo"},
            {"kick", "Expulsa a un jugador"},
            {"tp", "Teletransporta a un jugador"},
            {"teleport", "Teletransporta a un jugador"},
            {"say", "Envia un mensaje global"},
            {"gamemode", "Cambia el modo de juego"},
            {"give", "Da objetos a un jugador"},
            {"time", "Cambia la hora del mundo"},
            {"weather", "Cambia el clima"},
            {"difficulty", "Cambia la dificultad"},
            {"effect", "Aplica o quita efectos"},
            {"enchant", "Encanta el objeto en mano"},
            {"xp", "Da experiencia"},
            {"ban", "Banea a un jugador"},
            {"pardon", "Perdona a un jugador"},
            {"banlist", "Lista los jugadores baneados"},
            {"whitelist", "Gestiona la lista blanca"},
            {"setworldspawn", "Cambia el punto de aparicion del mundo"},
            {"spawnpoint", "Cambia tu punto de aparicion"},
            {"setblock", "Coloca un bloque"},
            {"fill", "Rellena una zona con bloques"},
            {"clone", "Copia una zona de bloques"},
            {"summon", "Invoca una entidad"},
            {"kill", "Mata entidades"},
            {"clear", "Vacia el inventario"},
            {"playsound", "Reproduce un sonido"},
            {"particle", "Genera particulas"},
            {"title", "Muestra un titulo en pantalla"},
            {"tellraw", "Envia un mensaje JSON"},
            {"scoreboard", "Gestiona marcadores"},
            {"worldborder", "Cambia el borde del mundo"},
            {"save-all", "Guarda el mundo"},
            {"save-on", "Activa el guardado automatico"},
            {"save-off", "Desactiva el guardado automatico"},
            {"op", "Da permisos de operador"},
            {"deop", "Quita permisos de operador"},
            {"stop", "Detiene el servidor"},
            {"gamerule", "Cambia reglas del juego"},
            {"defaultgamemode", "Cambia el modo de juego por defecto"},
            {"execute", "Ejecuta un comando desde otra entidad"},
            {"testfor", "Comprueba entidades"},
            {"testforblock", "Comprueba bloques"},
            {"achievement", "Gestiona logros"},
            {"blockdata", "Cambia datos de un bloque"},
            {"spreadplayers", "Reparte jugadores por el mapa"},
            {"toggledownfall", "Activa o desactiva la lluvia"},
            {"reload", "Recarga el servidor"},
            {"trigger", "Activa objetivos de scoreboard"},
            {"publish", "Publica el mundo en LAN"},
            {"setidletimeout", "Cambia el tiempo de inactividad"},
            {"proxyrole", "Gestiona los roles de Minecraft"}
    };
    private final Map<UUID, PermissionAttachment> attachments = new HashMap<UUID, PermissionAttachment>();
    private final Map<String, String> pendingRoles = new HashMap<String, String>();
    private final Map<UUID, String> manualRoles = new HashMap<UUID, String>();
    private final Map<UUID, String> activeRoles = new HashMap<UUID, String>();
    private final Map<String, String> pendingUsers = new HashMap<String, String>();
    private final Map<UUID, String> verifiedUsers = new HashMap<UUID, String>();
    private IAttributeKey<String> roleKey;
    private IAttributeKey<String> userKey;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        IAttributeManager manager = IAttributeManager.instance();
        roleKey = manager.initPrivateAttribute("proxyroles-role", String.class);
        userKey = manager.initPrivateAttribute("proxyroles-user", String.class);
        getServer().getPluginManager().registerEvents(new RoleListener(this), this);
        RoleCommand command = new RoleCommand(this);
        if (getCommand("proxyrole") != null) {
            getCommand("proxyrole").setExecutor(command);
            getCommand("proxyrole").setTabCompleter(command);
        }
        HelpCommand helpCommand = new HelpCommand(this);
        if (getCommand("comandos") != null) {
            getCommand("comandos").setExecutor(helpCommand);
            getCommand("comandos").setTabCompleter(helpCommand);
        }
        getLogger().info("ProxyRoles activo.");
    }

    @Override
    public void onDisable() {
        for (Map.Entry<UUID, PermissionAttachment> entry : attachments.entrySet()) {
            Player player = getServer().getPlayer(entry.getKey());
            if (player != null) player.removeAttachment(entry.getValue());
        }
        attachments.clear();
    }

    public IAttributeKey<String> roleKey() {
        return roleKey;
    }

    public IAttributeKey<String> userKey() {
        return userKey;
    }

    public String gatewaySecret() {
        String env = System.getenv("EAGLER_GATEWAY_SECRET");
        if (env != null && env.trim().length() > 0) return env.trim();
        String configured = getConfig().getString("gateway-secret", "");
        return configured == null ? "" : configured.trim();
    }

    public boolean gatewayAuthorized(String provided) {
        String expected = gatewaySecret();
        if (expected.length() == 0) return true;
        if (provided == null) return false;
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8));
    }

    public static int roleRank(String role) {
        if ("creator".equals(role)) return 3;
        if ("admin".equals(role)) return 2;
        if ("mod".equals(role)) return 1;
        return 0;
    }

    public String normalizeRole(String role) {
        String value = String.valueOf(role == null ? "" : role).toLowerCase(Locale.ROOT);
        if (value.equals("creator")) return "creator";
        if (value.equals("admin")) return "admin";
        if (value.equals("mod") || value.equals("moderator")) return "mod";
        return "user";
    }

    public void setPendingRole(String playerName, String role) {
        if (playerName == null) return;
        pendingRoles.put(playerName.toLowerCase(Locale.ROOT), normalizeRole(role));
    }

    public void setPendingUser(String playerName, String user) {
        if (playerName == null || user == null) return;
        pendingUsers.put(playerName.toLowerCase(Locale.ROOT), user);
    }

    public String takeVerifiedUser(Player player) {
        String user = pendingUsers.remove(player.getName().toLowerCase(Locale.ROOT));
        if (user != null) verifiedUsers.put(player.getUniqueId(), user);
        return user;
    }

    public String takeRole(Player player) {
        String role = pendingRoles.remove(player.getName().toLowerCase(Locale.ROOT));
        if (role != null && role.length() > 0) {
            manualRoles.remove(player.getUniqueId());
            return normalizeRole(role);
        }
        String manual = manualRoles.get(player.getUniqueId());
        if (manual != null) return manual;
        role = getConfig().getString("default-role", "user");
        return normalizeRole(role);
    }

    public void setManualRole(UUID player, String role) {
        manualRoles.put(player, normalizeRole(role));
    }

    public String roleOf(Player player) {
        String role = activeRoles.get(player.getUniqueId());
        if (role != null) return role;
        String manual = manualRoles.get(player.getUniqueId());
        return manual == null ? normalizeRole(getConfig().getString("default-role", "user")) : manual;
    }

    private boolean canUse(Player player, List<String> permissions, String name) {
        return permissions.contains("minecraft.command." + name)
                || permissions.contains("bukkit.command." + name)
                || player.hasPermission("minecraft.command." + name)
                || player.hasPermission("bukkit.command." + name);
    }

    public void sendHelp(Player player, int requestedPage) {
        String role = roleOf(player);
        List<String> permissions = getConfig().getStringList("roles." + role + ".permissions");
        Map<String, String> commands = new LinkedHashMap<String, String>();
        for (String[] entry : HELP_COMMANDS) {
            if (canUse(player, permissions, entry[0])) commands.put(entry[0], entry[1]);
        }
        for (String permission : permissions) {
            String name = null;
            if (permission.startsWith("minecraft.command.")) {
                name = permission.substring("minecraft.command.".length());
            } else if (permission.startsWith("bukkit.command.")) {
                name = permission.substring("bukkit.command.".length());
            } else if (permission.startsWith("essentials.")) {
                String candidate = permission.substring("essentials.".length());
                if (getServer().getPluginCommand(candidate) != null) name = candidate;
            } else if (permission.equals("proxyroles.manage")) {
                name = "proxyrole";
            }
            if (name != null && name.length() > 0 && !commands.containsKey(name)) {
                commands.put(name, "Comando del servidor");
            }
        }
        commands.put("help", "Muestra esta ayuda");
        commands.put("comandos", "Lista los comandos disponibles para tu rol");
        if (player.hasPermission("proxyroles.manage")) {
            commands.put("proxyrole", "Gestiona los roles de Minecraft");
        }

        List<String> names = new ArrayList<String>(commands.keySet());
        Collections.sort(names, String.CASE_INSENSITIVE_ORDER);
        int pageSize = 8;
        int pages = Math.max(1, (names.size() + pageSize - 1) / pageSize);
        int page = Math.max(1, Math.min(requestedPage, pages));
        player.sendMessage(ChatColor.DARK_GRAY + "---------- " + ChatColor.GOLD
                + "Comandos disponibles" + ChatColor.GRAY + " (" + page + "/" + pages + ")"
                + ChatColor.DARK_GRAY + " ----------");
        player.sendMessage(ChatColor.GRAY + "Rol: " + ChatColor.WHITE + role);
        if (names.isEmpty()) {
            player.sendMessage(ChatColor.GRAY + "No tienes comandos disponibles.");
            return;
        }
        int start = (page - 1) * pageSize;
        int end = Math.min(start + pageSize, names.size());
        for (int i = start; i < end; i++) {
            String name = names.get(i);
            player.sendMessage(ChatColor.YELLOW + "/" + name + ChatColor.GRAY + " - " + commands.get(name));
        }
        if (pages > 1) {
            player.sendMessage(ChatColor.GRAY + "Usa " + ChatColor.YELLOW + "/comandos <pagina>"
                    + ChatColor.GRAY + " para ver mas.");
        }
    }

    public void applyRole(Player player, String role) {
        String normalized = normalizeRole(role);
        PermissionAttachment old = attachments.remove(player.getUniqueId());
        if (old != null) {
            try {
                player.removeAttachment(old);
            } catch (IllegalArgumentException ignored) {
            }
        }
        PermissionAttachment attachment = player.addAttachment(this);
        List<String> permissions = getConfig().getStringList("roles." + normalized + ".permissions");
        for (String permission : permissions) {
            if (permission != null && permission.length() > 0) {
                attachment.setPermission(permission, true);
            }
        }
        attachments.put(player.getUniqueId(), attachment);
        activeRoles.put(player.getUniqueId(), normalized);
        player.recalculatePermissions();

        String prefix = ChatColor.translateAlternateColorCodes(
                '&',
                getConfig().getString("roles." + normalized + ".prefix", "")
        );
        try {
            player.setPlayerListName(prefix + player.getName());
        } catch (IllegalArgumentException ex) {
            try {
                player.setPlayerListName(ChatColor.translateAlternateColorCodes('&',
                        getConfig().getString("roles." + normalized + ".short-prefix", prefix)) + player.getName());
            } catch (IllegalArgumentException ignored) {
            }
            getLogger().warning("Nombre de TAB demasiado largo para " + player.getName() + ": " + ex.getMessage());
        }
        player.sendMessage(ChatColor.DARK_GRAY + "[" + ChatColor.AQUA + "Rol" + ChatColor.DARK_GRAY + "] "
                + ChatColor.GRAY + "Tu rol es " + ChatColor.WHITE + normalized + ChatColor.GRAY + ".");
    }

    public void removeRole(Player player) {
        PermissionAttachment attachment = attachments.remove(player.getUniqueId());
        if (attachment != null) {
            try {
                player.removeAttachment(attachment);
            } catch (IllegalArgumentException ignored) {
            }
        }
        activeRoles.remove(player.getUniqueId());
        manualRoles.remove(player.getUniqueId());
        verifiedUsers.remove(player.getUniqueId());
    }
}
