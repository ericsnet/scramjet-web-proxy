package net.eric.proxyconcurso;

import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftLoginEvent;
import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftWebSocketOpenEvent;
import org.bukkit.Bukkit;
import org.bukkit.GameMode;
import org.bukkit.Material;
import org.bukkit.command.Command;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityExplodeEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityRegainHealthEvent;
import org.bukkit.event.entity.FoodLevelChangeEvent;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerRespawnEvent;
import org.bukkit.projectiles.ProjectileSource;
import org.bukkit.entity.Projectile;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public class ConcursoListener implements Listener {
    private static final Set<String> ALLOWED_COMMANDS = new HashSet<String>(Arrays.asList(
            "help", "?", "tell", "msg", "message", "w", "whisper", "r", "reply", "me", "list", "ping"
    ));

    private final ProxyConcursoPlugin plugin;

    public ConcursoListener(ProxyConcursoPlugin plugin) {
        this.plugin = plugin;
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onWebSocketOpen(EaglercraftWebSocketOpenEvent event) {
        if (!plugin.gatewayAuthorized(event.getRawHeader("X-Proxy-Gateway-Secret"))) {
            plugin.getLogger().warning("WebSocket Concurso rechazado: secreto de gateway invalido o ausente.");
            event.setCancelled(true);
            event.getConnection().disconnect();
            return;
        }
        String kind = event.getRawHeader("X-Proxy-Concurso");
        String user = event.getRawHeader("X-Proxy-User");
        if (kind != null && kind.length() > 0) {
            event.getConnection().set(plugin.kindKey(), kind);
        }
        if (user != null && user.length() > 0) {
            event.getConnection().set(plugin.userKey(), user);
        }
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onLogin(EaglercraftLoginEvent event) {
        String user = event.getLoginConnection().get(plugin.userKey());
        String profile = event.getProfileUsername();
        if (user == null || user.length() == 0 || profile == null || !user.equalsIgnoreCase(profile)) {
            plugin.getLogger().warning("Login Concurso rechazado: identidad no verificada para " + profile);
            event.setMessage("La identidad del proxy no coincide con el perfil. Entra desde el Proxy Web.");
            event.setCancelled(true);
            return;
        }
        String kind = event.getLoginConnection().get(plugin.kindKey());
        plugin.setPendingUser(profile, user);
        plugin.setPendingKind(event.getProfileUsername(), kind);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onJoin(PlayerJoinEvent event) {
        plugin.onJoin(event.getPlayer());
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onQuit(PlayerQuitEvent event) {
        plugin.recordQuit(event.getPlayer());
        plugin.forget(event.getPlayer());
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onDeath(PlayerDeathEvent event) {
        Player player = event.getEntity();
        if (!plugin.isLive()) return;
        if (plugin.currentMatchForPlayer(player) == null) return;
        plugin.recordDeath(player);
        event.setKeepInventory(true);
        event.setDroppedExp(0);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onRespawn(PlayerRespawnEvent event) {
        if (!plugin.isLive()) return;
        Player player = event.getPlayer();
        if (plugin.currentMatchForPlayer(player) == null) return;
        event.setRespawnLocation(plugin.lobby());
        plugin.getServer().getScheduler().runTask(plugin, new Runnable() {
            @Override
            public void run() {
                if (player.isOnline()) {
                    player.setGameMode(GameMode.SPECTATOR);
                    player.teleport(plugin.lobby());
                }
            }
        });
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onBreak(BlockBreakEvent event) {
        if (plugin.isProtected(event.getPlayer())) event.setCancelled(true);
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onPlace(BlockPlaceEvent event) {
        if (plugin.isProtected(event.getPlayer())) event.setCancelled(true);
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onInteract(PlayerInteractEvent event) {
        if (!plugin.isProtected(event.getPlayer())) return;
        if (event.getItem() == null) return;
        Material type = event.getItem().getType();
        if (type == Material.BUCKET
                || type == Material.WATER_BUCKET
                || type == Material.LAVA_BUCKET
                || type == Material.FLINT_AND_STEEL
                || type == Material.TNT) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onExplode(EntityExplodeEvent event) {
        if (plugin.isLive()) event.blockList().clear();
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onPvp(EntityDamageByEntityEvent event) {
        if (!(event.getEntity() instanceof Player)) return;
        Player victim = (Player) event.getEntity();
        Player attacker = null;
        if (event.getDamager() instanceof Player) {
            attacker = (Player) event.getDamager();
        } else if (event.getDamager() instanceof Projectile) {
            ProjectileSource shooter = ((Projectile) event.getDamager()).getShooter();
            if (shooter instanceof Player) attacker = (Player) shooter;
        }
        if (attacker == null) return;
        if (!plugin.canFight(attacker, victim)) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onFood(FoodLevelChangeEvent event) {
        if (!(event.getEntity() instanceof Player)) return;
        Player player = (Player) event.getEntity();
        if (plugin.isInActiveMatch(player) && plugin.isNoHeal(player)) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onRegen(EntityRegainHealthEvent event) {
        if (!(event.getEntity() instanceof Player)) return;
        Player player = (Player) event.getEntity();
        if (plugin.isInActiveMatch(player) && plugin.isNoHeal(player)) {
            event.setCancelled(true);
        }
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onCommand(PlayerCommandPreprocessEvent event) {
        Player player = event.getPlayer();
        if (!plugin.isInActiveMatch(player)) return;
        String message = event.getMessage() == null ? "" : event.getMessage().trim();
        if (message.startsWith("/")) message = message.substring(1).trim();
        String name = message.split("\\s+", 2)[0].toLowerCase(Locale.ROOT);
        int colon = name.indexOf(':');
        if (colon >= 0) name = name.substring(colon + 1);
        if (!isAllowedCommand(name)) {
            event.setCancelled(true);
            player.sendMessage("\u00a7cDurante tu combate solo puedes usar comandos seguros (/help, mensajes).");
        }
    }

    private boolean isAllowedCommand(String name) {
        if (name == null || name.length() == 0) return false;
        if (ALLOWED_COMMANDS.contains(name)) return true;
        Command command = null;
        try {
            command = Bukkit.getPluginCommand(name);
        } catch (Exception ignored) {
        }
        if (command == null) return false;
        if (command.getName() != null && ALLOWED_COMMANDS.contains(command.getName().toLowerCase(Locale.ROOT))) {
            return true;
        }
        for (String alias : command.getAliases()) {
            if (alias != null && ALLOWED_COMMANDS.contains(alias.toLowerCase(Locale.ROOT))) return true;
        }
        return false;
    }
}
