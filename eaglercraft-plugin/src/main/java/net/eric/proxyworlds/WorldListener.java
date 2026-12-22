package net.eric.proxyworlds;

import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftLoginEvent;
import net.lax1dude.eaglercraft.backend.server.api.bukkit.event.EaglercraftWebSocketOpenEvent;
import org.bukkit.World;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Player;
import org.bukkit.entity.Projectile;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockIgniteEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.hanging.HangingBreakByEntityEvent;
import org.bukkit.event.hanging.HangingPlaceEvent;
import org.bukkit.event.player.PlayerBucketEmptyEvent;
import org.bukkit.event.player.PlayerBucketFillEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerPortalEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerShearEntityEvent;
import org.bukkit.event.player.PlayerTeleportEvent;
import org.bukkit.projectiles.ProjectileSource;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

public class WorldListener implements Listener {
    private final ProxyPlayerWorlds plugin;
    private final WorldManager worlds;
    private final Map<UUID, Long> lastDeny = new HashMap<UUID, Long>();

    public WorldListener(ProxyPlayerWorlds plugin, WorldManager worlds) {
        this.plugin = plugin;
        this.worlds = worlds;
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onWebSocketOpen(EaglercraftWebSocketOpenEvent event) {
        if (!plugin.gatewayAuthorized(event.getRawHeader("X-Proxy-Gateway-Secret"))) {
            plugin.getLogger().warning("WebSocket Mundos rechazado: secreto de gateway invalido o ausente.");
            event.setCancelled(true);
            event.getConnection().disconnect();
            return;
        }
        String user = event.getRawHeader("X-Proxy-User");
        if (user != null && user.length() > 0) {
            event.getConnection().set(plugin.userKey(), user);
        }
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onEaglerLogin(EaglercraftLoginEvent event) {
        String user = event.getLoginConnection().get(plugin.userKey());
        String profile = event.getProfileUsername();
        if (user == null || user.length() == 0 || profile == null || !user.equalsIgnoreCase(profile)) {
            plugin.getLogger().warning("Login Mundos rechazado: identidad no verificada para " + profile);
            event.setMessage("La identidad del proxy no coincide con el perfil. Entra desde el Proxy Web.");
            event.setCancelled(true);
            return;
        }
        plugin.setPendingUser(profile, user);
    }

    @EventHandler(priority = EventPriority.MONITOR)
    public void onJoin(PlayerJoinEvent event) {
        String verified = plugin.takeVerifiedUser(event.getPlayer());
        if (verified == null || !verified.equalsIgnoreCase(event.getPlayer().getName())) {
            event.getPlayer().kickPlayer("La identidad del proxy no coincide con el perfil. Entra desde el Proxy Web.");
            return;
        }
        plugin.requestTeleport(event.getPlayer());
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        Player player = event.getPlayer();
        plugin.clearVerified(player.getUniqueId());
        plugin.clearPending(player.getUniqueId());
        World world = player.getWorld();
        if (worlds.isPrivate(world)) worlds.scheduleUnload(world);
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onBreak(BlockBreakEvent event) {
        if (!worlds.canBuild(event.getPlayer(), event.getBlock().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onPlace(BlockPlaceEvent event) {
        if (!worlds.canBuild(event.getPlayer(), event.getBlock().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onInteract(PlayerInteractEvent event) {
        if (event.getClickedBlock() == null) return;
        Action action = event.getAction();
        if (action != Action.RIGHT_CLICK_BLOCK && action != Action.LEFT_CLICK_BLOCK) return;
        if (!worlds.canBuild(event.getPlayer(), event.getClickedBlock().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onInteractEntity(PlayerInteractEntityEvent event) {
        if (!worlds.canBuild(event.getPlayer(), event.getRightClicked().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onBucketEmpty(PlayerBucketEmptyEvent event) {
        if (!worlds.canBuild(event.getPlayer(), event.getBlockClicked().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onBucketFill(PlayerBucketFillEvent event) {
        if (!worlds.canBuild(event.getPlayer(), event.getBlockClicked().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onHangingBreak(HangingBreakByEntityEvent event) {
        Entity remover = event.getRemover();
        if (remover instanceof Player) {
            Player player = (Player) remover;
            if (!worlds.canBuild(player, event.getEntity().getWorld())) {
                event.setCancelled(true);
                deny(player);
            }
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onHangingPlace(HangingPlaceEvent event) {
        Player player = event.getPlayer();
        if (player != null && !worlds.canBuild(player, event.getEntity().getWorld())) {
            event.setCancelled(true);
            deny(player);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onShear(PlayerShearEntityEvent event) {
        if (!worlds.canBuild(event.getPlayer(), event.getEntity().getWorld())) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onIgnite(BlockIgniteEvent event) {
        Player player = event.getPlayer();
        if (player != null && !worlds.canBuild(player, event.getBlock().getWorld())) {
            event.setCancelled(true);
            deny(player);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onDamage(EntityDamageByEntityEvent event) {
        Entity damager = event.getDamager();
        Player player = null;
        if (damager instanceof Player) {
            player = (Player) damager;
        } else if (damager instanceof Projectile) {
            ProjectileSource shooter = ((Projectile) damager).getShooter();
            if (shooter instanceof Player) player = (Player) shooter;
        }
        if (player == null) return;
        World world = event.getEntity().getWorld();
        if (!worlds.canBuild(player, world)) {
            event.setCancelled(true);
            deny(player);
            return;
        }
        if (event.getEntity() instanceof Player && worlds.isPrivate(world) && !world.getPVP()) {
            event.setCancelled(true);
            deny(player);
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onTeleport(PlayerTeleportEvent event) {
        if (event.getTo() == null || event.getFrom() == null) return;
        World from = event.getFrom().getWorld();
        World to = event.getTo().getWorld();
        if (to != null && from != null && from != to && worlds.isPrivate(from)) {
            worlds.scheduleUnload(from);
        }
        if (to == null || !worlds.isPrivate(to)) return;
        if (event.getFrom().getWorld() == to) return;
        UUID owner = worlds.ownerOf(to);
        if (owner != null && !worlds.canEnter(event.getPlayer(), owner)) {
            event.setCancelled(true);
            deny(event.getPlayer());
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onPortal(PlayerPortalEvent event) {
        if (event.getFrom() != null && worlds.isPrivate(event.getFrom().getWorld())) {
            event.setCancelled(true);
            event.getPlayer().sendMessage(ProxyPlayerWorlds.PREFIX + "Los portales estan desactivados en los mundos privados.");
        }
    }

    private void deny(Player player) {
        long now = System.currentTimeMillis();
        Long last = lastDeny.get(player.getUniqueId());
        if (last != null && now - last < 2000L) return;
        lastDeny.put(player.getUniqueId(), now);
        player.sendMessage(ProxyPlayerWorlds.PREFIX + "No tienes permiso para hacer eso en este mundo.");
    }
}
