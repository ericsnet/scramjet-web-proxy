package net.eric.proxyroles;

import net.lax1dude.eaglercraft.backend.server.api.attribute.IAttributeKey;
import net.lax1dude.eaglercraft.backend.server.api.attribute.IAttributeManager;
import org.bukkit.ChatColor;
import org.bukkit.entity.Player;
import org.bukkit.permissions.PermissionAttachment;
import org.bukkit.plugin.java.JavaPlugin;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

public class ProxyRolesPlugin extends JavaPlugin {
    private final Map<UUID, PermissionAttachment> attachments = new HashMap<UUID, PermissionAttachment>();
    private final Map<String, String> pendingRoles = new HashMap<String, String>();
    private final Map<UUID, String> manualRoles = new HashMap<UUID, String>();
    private final Map<UUID, String> activeRoles = new HashMap<UUID, String>();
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

    public String takeRole(Player player) {
        String manual = manualRoles.get(player.getUniqueId());
        if (manual != null) return manual;
        String role = pendingRoles.remove(player.getName().toLowerCase(Locale.ROOT));
        if (role == null || role.length() == 0) {
            role = getConfig().getString("default-role", "user");
        }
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
    }
}
