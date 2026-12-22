package net.eric.proxyworlds;

import org.bukkit.Bukkit;
import org.bukkit.Difficulty;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.WorldCreator;
import org.bukkit.WorldType;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.File;
import java.io.IOException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public class WorldManager {
    private final ProxyPlayerWorlds plugin;
    private final WorldStore store;
    private final Set<String> unloading = new HashSet<String>();

    public WorldManager(ProxyPlayerWorlds plugin, WorldStore store) {
        this.plugin = plugin;
        this.store = store;
    }

    public void onDisable() {
        for (World world : Bukkit.getWorlds()) {
            if (isPrivate(world)) {
                world.save();
            }
        }
    }

    public String prefix() {
        return plugin.getConfig().getString("world-prefix", "pw_");
    }

    public String worldName(UUID owner) {
        return prefix() + owner.toString().replace("-", "");
    }

    public boolean isPrivate(World world) {
        return world != null && world.getName().startsWith(prefix());
    }

    public UUID ownerOf(World world) {
        if (!isPrivate(world)) return null;
        String raw = world.getName().substring(prefix().length());
        if (raw.length() != 32) return null;
        String dashed = raw.substring(0, 8) + "-" + raw.substring(8, 12) + "-"
                + raw.substring(12, 16) + "-" + raw.substring(16, 20) + "-" + raw.substring(20);
        try {
            return UUID.fromString(dashed);
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    public World lobby() {
        String name = plugin.getConfig().getString("lobby-world", "world");
        World world = Bukkit.getWorld(name);
        if (world == null) world = Bukkit.getWorlds().get(0);
        return world;
    }

    public int loadedPrivateWorlds() {
        int count = 0;
        for (World world : Bukkit.getWorlds()) {
            if (isPrivate(world)) count++;
        }
        return count;
    }

    public World loadOrCreate(UUID owner, String ownerName) {
        String name = worldName(owner);
        World loaded = Bukkit.getWorld(name);
        if (loaded != null) {
            store.setOwnerName(owner, ownerName);
            return loaded;
        }

        int max = plugin.getConfig().getInt("max-loaded-worlds", 8);
        if (max > 0 && loadedPrivateWorlds() >= max) {
            plugin.getLogger().warning("Limite de mundos cargados alcanzado (" + max + ").");
            return null;
        }

        store.setOwnerName(owner, ownerName);

        File container = Bukkit.getWorldContainer();
        File folder = new File(container, name);
        boolean createdFolder = false;
        if (!folder.exists()) {
            createdFolder = copyTemplate(folder);
        }

        WorldCreator creator = new WorldCreator(name);
        creator.environment(World.Environment.NORMAL);
        creator.type(WorldType.NORMAL);
        creator.generateStructures(true);
        World world = creator.createWorld();
        if (world == null) {
            plugin.getLogger().warning("No se pudo cargar el mundo " + name);
            return null;
        }

        configure(world, createdFolder);
        return world;
    }

    private void configure(World world, boolean created) {
        world.setKeepSpawnInMemory(false);
        world.setAutoSave(true);
        world.setDifficulty(Difficulty.NORMAL);
        world.setPVP(plugin.getConfig().getBoolean("pvp", false));
        world.setStorm(false);
        world.setThundering(false);

        world.setGameRuleValue("doFireTick", "false");
        world.setGameRuleValue("mobGriefing", "false");
        world.setGameRuleValue("keepInventory", plugin.getConfig().getBoolean("keep-inventory", true) ? "true" : "false");
        world.setGameRuleValue("naturalRegeneration", "true");
        world.setGameRuleValue("announceAdvancements", "false");
        world.setGameRuleValue("doMobSpawning", "true");

        double border = plugin.getConfig().getDouble("border-size", 2000);
        world.getWorldBorder().setCenter(0, 0);
        world.getWorldBorder().setSize(border);

        Location spawn = world.getSpawnLocation();
        int x = spawn.getBlockX();
        int z = spawn.getBlockZ();
        int y = world.getHighestBlockYAt(x, z) + 1;
        if (created || y > 1) {
            world.setSpawnLocation(x, y, z);
        }
    }

    private boolean copyTemplate(File target) {
        String templatePath = plugin.getConfig().getString("template-dir", "");
        if (templatePath == null || templatePath.length() == 0) return false;
        File template = new File(templatePath);
        if (!new File(template, "level.dat").isFile()) {
            plugin.getLogger().warning("No hay plantilla valida en " + template.getAbsolutePath());
            return false;
        }
        try {
            final Path source = template.toPath();
            final Path destination = target.toPath();
            Files.walkFileTree(source, new SimpleFileVisitor<Path>() {
                @Override
                public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) throws IOException {
                    String name = dir.getFileName() == null ? "" : dir.getFileName().toString();
                    if (!dir.equals(source) && isSkippedDirectory(name)) {
                        return FileVisitResult.SKIP_SUBTREE;
                    }
                    Files.createDirectories(destination.resolve(source.relativize(dir).toString()));
                    return FileVisitResult.CONTINUE;
                }

                @Override
                public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                    String name = file.getFileName() == null ? "" : file.getFileName().toString();
                    if (isSkippedFile(name)) return FileVisitResult.CONTINUE;
                    Path out = destination.resolve(source.relativize(file).toString());
                    if (out.getParent() != null) Files.createDirectories(out.getParent());
                    Files.copy(file, out, StandardCopyOption.REPLACE_EXISTING);
                    return FileVisitResult.CONTINUE;
                }
            });
            return true;
        } catch (IOException ex) {
            plugin.getLogger().warning("No se pudo copiar la plantilla: " + ex.getMessage());
            deleteRecursive(target);
            return false;
        }
    }

    private boolean isSkippedDirectory(String name) {
        return name.equals("playerdata") || name.equals("stats") || name.equals("advancements");
    }

    private boolean isSkippedFile(String name) {
        return name.equals("session.lock") || name.equals("uid.dat");
    }

    public void teleportToOwnWorld(Player player) {
        World world = loadOrCreate(player.getUniqueId(), player.getName());
        if (world == null) {
            player.sendMessage(ProxyPlayerWorlds.PREFIX + "Tu mundo no esta disponible ahora mismo. Intentalo en unos segundos.");
            return;
        }
        player.setGameMode(GameMode.SURVIVAL);
        player.teleport(world.getSpawnLocation());
        player.sendMessage(ProxyPlayerWorlds.PREFIX + "Has entrado en tu mundo.");
    }

    public void teleportToGuestWorld(Player player, UUID owner) {
        if (!canEnter(player, owner)) {
            player.sendMessage(ProxyPlayerWorlds.PREFIX + "No tienes permiso para entrar en ese mundo.");
            return;
        }
        World world = loadOrCreate(owner, store.ownerName(owner));
        if (world == null) {
            player.sendMessage(ProxyPlayerWorlds.PREFIX + "Ese mundo no esta disponible ahora mismo.");
            return;
        }
        player.setGameMode(GameMode.SURVIVAL);
        player.teleport(world.getSpawnLocation());
        String ownerName = store.ownerName(owner);
        player.sendMessage(ProxyPlayerWorlds.PREFIX + "Has entrado en el mundo de " + (ownerName == null ? "otro jugador" : ownerName) + ".");
    }

    public void teleportToWorld(Player player, UUID owner) {
        World world = loadOrCreate(owner, store.ownerName(owner));
        if (world == null) {
            player.sendMessage(ProxyPlayerWorlds.PREFIX + "Ese mundo no esta disponible ahora mismo.");
            return;
        }
        player.setGameMode(GameMode.SURVIVAL);
        player.teleport(world.getSpawnLocation());
    }

    public void teleportToLobby(Player player) {
        World from = player.getWorld();
        player.setGameMode(GameMode.ADVENTURE);
        player.teleport(lobby().getSpawnLocation());
        if (isPrivate(from)) scheduleUnload(from);
    }

    public void unloadEmptyPrivateWorlds() {
        for (World world : Bukkit.getWorlds()) {
            if (isPrivate(world) && world.getPlayers().isEmpty()) {
                scheduleUnload(world);
            }
        }
    }

    public boolean isOwnerOnline(UUID owner) {
        return Bukkit.getPlayer(owner) != null;
    }

    public boolean canEnter(Player player, UUID owner) {
        if (owner == null) return false;
        if (player.getUniqueId().equals(owner)) return true;
        if (player.hasPermission("proxyworlds.admin")) return true;
        WorldStore.Member member = store.member(owner, player.getUniqueId());
        if (member == null) return false;
        return isOwnerOnline(owner) || member.offline;
    }

    public boolean canBuild(Player player, World world) {
        if (!isPrivate(world)) return true;
        UUID owner = ownerOf(world);
        if (owner == null) return true;
        if (player.getUniqueId().equals(owner)) return true;
        if (player.hasPermission("proxyworlds.admin")) return true;
        return store.canBuild(owner, player.getUniqueId());
    }

    public void scheduleUnload(final World world) {
        if (!isPrivate(world)) return;
        final String name = world.getName();
        if (unloading.contains(name)) return;
        unloading.add(name);
        long delay = Math.max(5, plugin.getConfig().getInt("unload-delay-seconds", 30)) * 20L;
        Bukkit.getScheduler().runTaskLater(plugin, new Runnable() {
            @Override
            public void run() {
                unloading.remove(name);
                World current = Bukkit.getWorld(name);
                if (current == null) return;
                if (!current.getPlayers().isEmpty()) return;
                current.save();
                Bukkit.unloadWorld(current, true);
            }
        }, delay);
    }

    public void kickFromWorld(Player player, UUID owner) {
        if (player.getWorld().getName().equals(worldName(owner))) {
            teleportToLobby(player);
            player.sendMessage(ProxyPlayerWorlds.PREFIX + "Has salido de ese mundo.");
        }
    }

    public void deleteWorld(UUID owner) {
        World world = Bukkit.getWorld(worldName(owner));
        if (world != null) {
            List<Player> players = world.getPlayers();
            for (Player player : players) {
                teleportToLobby(player);
            }
            world.save();
            Bukkit.unloadWorld(world, true);
        }
        File folder = new File(Bukkit.getWorldContainer(), worldName(owner));
        deleteRecursive(folder);
        store.deleteWorld(owner);
    }

    private void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursive(child);
        }
        if (!file.delete()) {
            plugin.getLogger().warning("No se pudo borrar " + file.getAbsolutePath());
        }
    }
}
