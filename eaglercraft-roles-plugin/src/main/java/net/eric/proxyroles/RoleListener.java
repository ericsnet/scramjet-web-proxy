package net.eric.proxyroles;

import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftLoginEvent;
import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftWebSocketOpenEvent;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;

public class RoleListener implements Listener {
    private final ProxyRolesPlugin plugin;

    public RoleListener(ProxyRolesPlugin plugin) {
        this.plugin = plugin;
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onWebSocketOpen(EaglercraftWebSocketOpenEvent event) {
        if (!plugin.gatewayAuthorized(event.getRawHeader("X-Proxy-Gateway-Secret"))) {
            plugin.getLogger().warning("WebSocket Eaglercraft rechazado: secreto de gateway invalido o ausente.");
            event.setCancelled(true);
            event.getConnection().disconnect();
            return;
        }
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
        String user = event.getLoginConnection().get(plugin.userKey());
        String profile = event.getProfileUsername();
        if (user == null || user.length() == 0 || profile == null || !user.equalsIgnoreCase(profile)) {
            plugin.getLogger().warning("Login Eaglercraft rechazado: identidad no verificada para " + profile);
            event.setMessage("La identidad del proxy no coincide con el perfil. Entra desde el Proxy Web.");
            event.setCancelled(true);
            return;
        }
        String role = event.getLoginConnection().get(plugin.roleKey());
        if (role == null) {
            plugin.getLogger().warning("Login Eaglercraft sin rol de proxy para " + event.getProfileUsername());
        }
        plugin.setPendingUser(profile, user);
        plugin.setPendingRole(event.getProfileUsername(), role);
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onCommandPreprocess(PlayerCommandPreprocessEvent event) {
        String message = event.getMessage();
        if (message == null) return;
        String trimmed = message.trim();
        if (!(trimmed.equals("/") || trimmed.equalsIgnoreCase("/help")
                || trimmed.toLowerCase().startsWith("/help "))) {
            return;
        }
        event.setCancelled(true);
        int page = 1;
        String[] parts = trimmed.split("\\s+");
        if (parts.length > 1) {
            try {
                page = Integer.parseInt(parts[1]);
            } catch (NumberFormatException ignored) {
                page = 1;
            }
        }
        plugin.sendHelp(event.getPlayer(), page);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onJoin(PlayerJoinEvent event) {
        String verified = plugin.takeVerifiedUser(event.getPlayer());
        if (verified == null || !verified.equalsIgnoreCase(event.getPlayer().getName())) {
            event.getPlayer().kickPlayer("La identidad del proxy no coincide con el perfil. Entra desde el Proxy Web.");
            return;
        }
        String role = plugin.takeRole(event.getPlayer());
        plugin.applyRole(event.getPlayer(), role);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onQuit(PlayerQuitEvent event) {
        plugin.removeRole(event.getPlayer());
    }
}
