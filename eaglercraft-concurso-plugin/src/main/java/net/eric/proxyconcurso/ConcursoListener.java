package net.eric.proxyconcurso;

import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftLoginEvent;
import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftWebSocketOpenEvent;
import org.bukkit.GameMode;
import org.bukkit.Material;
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
    private static final Set<String> BLOCKED_COMMANDS = new HashSet<String>(Arrays.asList(
            "/gamemode", "/tp", "/teleport", "/give", "/effect", "/enchant", "/xp",
            "/setblock", "/fill", "/clone", "/summon", "/kill", "/clear", "/worldborder",
            "/gamerule", "/op", "/deop", "/stop", "/reload", "/proxyrole", "/heal",
            "/feed", "/god", "/fly", "/vanish", "/time", "/weather", "/difficulty"
    ));

    private final ProxyConcursoPlugin plugin;

    public ConcursoListener(ProxyConcursoPlugin plugin) {
        this.plugin = plugin;
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onWebSocketOpen(EaglercraftWebSocketOpenEvent event) {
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
        String kind = event.getLoginConnection().get(plugin.kindKey());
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
        String message = event.getMessage().toLowerCase(Locale.ROOT).trim();
        for (String command : BLOCKED_COMMANDS) {
            if (message.equals(command) || message.startsWith(command + " ")) {
                event.setCancelled(true);
                player.sendMessage("\u00a7cDurante tu combate no puedes usar comandos de staff.");
                return;
            }
        }
    }
}
