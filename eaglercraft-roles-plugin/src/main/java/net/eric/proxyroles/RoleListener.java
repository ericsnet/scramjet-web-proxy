package net.eric.proxyroles;

import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftLoginEvent;
import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftWebSocketOpenEvent;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;

public class RoleListener implements Listener {
    private final ProxyRolesPlugin plugin;

    public RoleListener(ProxyRolesPlugin plugin) {
        this.plugin = plugin;
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onWebSocketOpen(EaglercraftWebSocketOpenEvent event) {
        String role = event.getRawHeader("X-Proxy-Role");
        String user = event.getRawHeader("X-Proxy-User");
        if (role != null || user != null) {
            plugin.getLogger().fine("WebSocket Eaglercraft: user=" + user + " role=" + role);
        }
        if (role != null && role.length() > 0) {
            event.getConnection().set(plugin.roleKey(), plugin.normalizeRole(role));
        }
        if (user != null && user.length() > 0) {
            event.getConnection().set(plugin.userKey(), user);
        }
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onEaglerLogin(EaglercraftLoginEvent event) {
        String role = event.getLoginConnection().get(plugin.roleKey());
        if (role == null) {
            plugin.getLogger().warning("Login Eaglercraft sin rol de proxy para " + event.getProfileUsername());
        }
        plugin.setPendingRole(event.getProfileUsername(), role);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onJoin(PlayerJoinEvent event) {
        String role = plugin.takeRole(event.getPlayer());
        plugin.applyRole(event.getPlayer(), role);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onQuit(PlayerQuitEvent event) {
        plugin.removeRole(event.getPlayer());
    }
}
