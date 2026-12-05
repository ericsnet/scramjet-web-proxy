package net.eric.proxyworlds;

import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

public class ProxyPlayerWorlds extends JavaPlugin {
    public static final String PREFIX = ChatColor.DARK_GRAY + "[" + ChatColor.AQUA + "Mundos" + ChatColor.DARK_GRAY + "] " + ChatColor.GRAY;

    private WorldStore store;
    private WorldManager worlds;
    private BukkitTask authTask;
    private final Set<UUID> pending = new HashSet<UUID>();
    private final Map<UUID, UUID> pendingTarget = new HashMap<UUID, UUID>();

    @Override
    public void onEnable() {
        saveDefaultConfig();
        this.store = new WorldStore(this);
        this.worlds = new WorldManager(this, store);

        getServer().getPluginManager().registerEvents(new WorldListener(this, worlds), this);

        MyWorldCommand command = new MyWorldCommand(this, worlds, store);
        if (getCommand("myworld") != null) {
            getCommand("myworld").setExecutor(command);
            getCommand("myworld").setTabCompleter(command);
        }

        authTask = getServer().getScheduler().runTaskTimer(this, new Runnable() {
            @Override
            public void run() {
                pollAuth();
            }
        }, 20L, 20L);

        getLogger().info("ProxyPlayerWorlds activo. Mundos en " + Bukkit.getWorldContainer().getAbsolutePath());
    }

    @Override
    public void onDisable() {
        if (authTask != null) authTask.cancel();
        if (worlds != null) worlds.onDisable();
        if (store != null) store.save();
    }

    public WorldStore getStore() {
        return store;
    }

    public WorldManager getWorlds() {
        return worlds;
    }

    public void requestTeleport(Player player) {
        pending.add(player.getUniqueId());
        pendingTarget.remove(player.getUniqueId());
    }

    public void requestTeleport(Player player, UUID owner) {
        pending.add(player.getUniqueId());
        pendingTarget.put(player.getUniqueId(), owner);
    }

    public void clearPending(UUID player) {
        pending.remove(player);
        pendingTarget.remove(player);
    }

    private void pollAuth() {
        for (Player player : Bukkit.getOnlinePlayers()) {
            UUID id = player.getUniqueId();
            if (!pending.contains(id)) continue;
            if (!isAuthenticated(player)) continue;
            pending.remove(id);
            UUID owner = pendingTarget.remove(id);
            if (owner != null) {
                worlds.teleportToGuestWorld(player, owner);
            } else {
                worlds.teleportToOwnWorld(player);
            }
        }
    }

    /**
     * AuthMe 5.x expone isAuthenticated(Player). Se usa reflexion para que el
     * plugin siga funcionando aunque AuthMe no este instalado.
     */
    public boolean isAuthenticated(Player player) {
        String[] apis = {
                "fr.xephi.authme.api.v5.AuthMeApi",
                "fr.xephi.authme.api.v3.AuthMeApi"
        };
        for (String name : apis) {
            try {
                Class<?> apiClass = Class.forName(name);
                Object api = apiClass.getMethod("getInstance").invoke(null);
                Object result = apiClass.getMethod("isAuthenticated", Player.class).invoke(api, player);
                return Boolean.TRUE.equals(result);
            } catch (ClassNotFoundException e) {
                // Probar la siguiente version de la API.
            } catch (Throwable t) {
                getLogger().warning("No se pudo consultar AuthMe: " + t.getMessage());
                return false;
            }
        }
        // AuthMe no esta instalado: no bloquear el teleport.
        return true;
    }
}
