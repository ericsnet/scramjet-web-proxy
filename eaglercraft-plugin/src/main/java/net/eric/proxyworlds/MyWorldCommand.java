package net.eric.proxyworlds;

import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.OfflinePlayer;
import org.bukkit.World;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.entity.Player;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

public class MyWorldCommand implements CommandExecutor, TabCompleter {
    private final ProxyPlayerWorlds plugin;
    private final WorldManager worlds;
    private final WorldStore store;

    private static final List<String> SUBCOMMANDS = Arrays.asList(
            "help", "join", "leave", "invite", "uninvite", "build", "offline",
            "members", "kick", "invites", "spawn", "setspawn", "admin"
    );

    public MyWorldCommand(ProxyPlayerWorlds plugin, WorldManager worlds, WorldStore store) {
        this.plugin = plugin;
        this.worlds = worlds;
        this.store = store;
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!(sender instanceof Player)) {
            sender.sendMessage("Este comando solo se puede usar como jugador.");
            return true;
        }
        Player player = (Player) sender;
        if (!player.hasPermission("proxyworlds.use")) {
            msg(player, "No tienes permiso para usar los mundos privados.");
            return true;
        }
        if (!plugin.isAuthenticated(player)) {
            msg(player, "Primero tienes que iniciar sesion con /login o registrarte con /register.");
            return true;
        }
        if (args.length == 0) {
            worlds.teleportToOwnWorld(player);
            return true;
        }

        String sub = args[0].toLowerCase();
        if (sub.equals("help")) {
            help(player);
        } else if (sub.equals("join")) {
            join(player, args);
        } else if (sub.equals("leave")) {
            worlds.teleportToLobby(player);
            msg(player, "Has vuelto al lobby.");
        } else if (sub.equals("invite")) {
            invite(player, args);
        } else if (sub.equals("uninvite")) {
            uninvite(player, args);
        } else if (sub.equals("build")) {
            setFlag(player, args, true);
        } else if (sub.equals("offline")) {
            setFlag(player, args, false);
        } else if (sub.equals("members")) {
            members(player);
        } else if (sub.equals("kick")) {
            kick(player, args);
        } else if (sub.equals("invites")) {
            invites(player);
        } else if (sub.equals("spawn")) {
            World world = worlds.loadOrCreate(player.getUniqueId(), player.getName());
            if (world != null) player.teleport(world.getSpawnLocation());
        } else if (sub.equals("setspawn")) {
            setSpawn(player);
        } else if (sub.equals("admin")) {
            admin(player, args);
        } else {
            msg(player, "Comando desconocido. Usa /myworld help.");
        }
        return true;
    }

    private void help(Player player) {
        msg(player, "Comandos de mundos privados:");
        player.sendMessage(ChatColor.AQUA + "/myworld" + ChatColor.GRAY + " - entrar en tu mundo");
        player.sendMessage(ChatColor.AQUA + "/myworld join <dueno>" + ChatColor.GRAY + " - visitar un mundo");
        player.sendMessage(ChatColor.AQUA + "/myworld leave" + ChatColor.GRAY + " - volver al lobby");
        player.sendMessage(ChatColor.AQUA + "/myworld invite <jugador>" + ChatColor.GRAY + " - invitar");
        player.sendMessage(ChatColor.AQUA + "/myworld uninvite <jugador>" + ChatColor.GRAY + " - quitar invitacion");
        player.sendMessage(ChatColor.AQUA + "/myworld build <jugador> on|off" + ChatColor.GRAY + " - permitir construir");
        player.sendMessage(ChatColor.AQUA + "/myworld offline <jugador> on|off" + ChatColor.GRAY + " - permitir entrar si estas desconectado");
        player.sendMessage(ChatColor.AQUA + "/myworld members" + ChatColor.GRAY + " - ver invitados");
        player.sendMessage(ChatColor.AQUA + "/myworld kick <jugador>" + ChatColor.GRAY + " - expulsar del mundo");
        player.sendMessage(ChatColor.AQUA + "/myworld invites" + ChatColor.GRAY + " - ver tus invitaciones");
        player.sendMessage(ChatColor.AQUA + "/myworld spawn" + ChatColor.GRAY + " - ir al spawn de tu mundo");
        player.sendMessage(ChatColor.AQUA + "/myworld setspawn" + ChatColor.GRAY + " - fijar el spawn de tu mundo");
    }

    private void join(Player player, String[] args) {
        if (args.length < 2) {
            msg(player, "Uso: /myworld join <dueno>");
            return;
        }
        UUID owner = resolveOwner(args[1]);
        if (owner == null) {
            msg(player, "No encuentro ese mundo. Pide al dueno que te invite.");
            return;
        }
        if (!store.isMember(owner, player.getUniqueId())) {
            msg(player, "No tienes invitacion para ese mundo.");
            return;
        }
        if (!worlds.canEnter(player, owner)) {
            msg(player, "El dueno esta desconectado y no tienes permiso de acceso offline.");
            return;
        }
        worlds.teleportToGuestWorld(player, owner);
    }

    private void invite(Player player, String[] args) {
        if (args.length < 2) {
            msg(player, "Uso: /myworld invite <jugador>");
            return;
        }
        UUID owner = player.getUniqueId();
        store.setOwnerName(owner, player.getName());
        int max = plugin.getConfig().getInt("max-members", 10);
        if (store.members(owner).size() >= max && store.findMemberByName(owner, args[1]) == null) {
            msg(player, "Tu mundo ya tiene el maximo de invitados (" + max + ").");
            return;
        }
        OfflinePlayer target = resolveTarget(args[1]);
        if (target == null || target.getUniqueId() == null) {
            msg(player, "No encuentro a ese jugador.");
            return;
        }
        if (target.getUniqueId().equals(owner)) {
            msg(player, "No puedes invitarte a ti mismo.");
            return;
        }
        String targetName = target.getName() == null ? args[1] : target.getName();
        boolean build = plugin.getConfig().getBoolean("default-build", true);
        boolean offline = plugin.getConfig().getBoolean("default-offline", false);
        store.addMember(owner, target.getUniqueId(), targetName, build, offline);
        msg(player, "Has invitado a " + targetName + " a tu mundo.");
        Player online = Bukkit.getPlayer(target.getUniqueId());
        if (online != null) {
            msg(online, player.getName() + " te ha invitado a su mundo. Usa /myworld join " + player.getName() + ".");
        }
    }

    private void uninvite(Player player, String[] args) {
        if (args.length < 2) {
            msg(player, "Uso: /myworld uninvite <jugador>");
            return;
        }
        UUID owner = player.getUniqueId();
        WorldStore.Member member = store.findMemberByName(owner, args[1]);
        if (member == null) {
            msg(player, "Ese jugador no esta invitado.");
            return;
        }
        store.removeMember(owner, member.uuid);
        msg(player, "Has quitado la invitacion a " + member.name + ".");
        Player online = Bukkit.getPlayer(member.uuid);
        if (online != null) worlds.kickFromWorld(online, owner);
    }

    private void setFlag(Player player, String[] args, boolean buildFlag) {
        String command = buildFlag ? "build" : "offline";
        if (args.length < 3) {
            msg(player, "Uso: /myworld " + command + " <jugador> on|off");
            return;
        }
        UUID owner = player.getUniqueId();
        WorldStore.Member member = store.findMemberByName(owner, args[1]);
        if (member == null) {
            msg(player, "Ese jugador no esta invitado.");
            return;
        }
        boolean value;
        if (args[2].equalsIgnoreCase("on") || args[2].equalsIgnoreCase("si") || args[2].equalsIgnoreCase("true")) {
            value = true;
        } else if (args[2].equalsIgnoreCase("off") || args[2].equalsIgnoreCase("no") || args[2].equalsIgnoreCase("false")) {
            value = false;
        } else {
            msg(player, "Usa on u off.");
            return;
        }
        if (buildFlag) member.build = value;
        else member.offline = value;
        store.save();
        msg(player, (buildFlag ? "Construir" : "Acceso offline") + " para " + member.name + ": " + (value ? "activado" : "desactivado") + ".");
        Player online = Bukkit.getPlayer(member.uuid);
        if (online != null && value) {
            msg(online, "El dueno ha cambiado tus permisos en su mundo.");
        }
    }

    private void members(Player player) {
        UUID owner = player.getUniqueId();
        if (!store.members(owner).isEmpty()) store.setOwnerName(owner, player.getName());
        msg(player, "Invitados de tu mundo:");
        if (store.members(owner).isEmpty()) {
            player.sendMessage(ChatColor.GRAY + "  (ninguno) Usa /myworld invite <jugador>.");
            return;
        }
        for (WorldStore.Member member : store.members(owner).values()) {
            String build = member.build ? ChatColor.GREEN + "construir" : ChatColor.RED + "solo visitar";
            String offline = member.offline ? ChatColor.GREEN + "offline" : ChatColor.GRAY + "solo online";
            player.sendMessage(ChatColor.AQUA + "  " + member.name + ChatColor.GRAY + " - " + build + ChatColor.GRAY + ", " + offline);
        }
    }

    private void kick(Player player, String[] args) {
        if (args.length < 2) {
            msg(player, "Uso: /myworld kick <jugador>");
            return;
        }
        Player target = Bukkit.getPlayerExact(args[1]);
        if (target == null) {
            msg(player, "Ese jugador no esta conectado.");
            return;
        }
        UUID owner = player.getUniqueId();
        if (!target.getWorld().getName().equals(worlds.worldName(owner))) {
            msg(player, "Ese jugador no esta en tu mundo.");
            return;
        }
        worlds.kickFromWorld(target, owner);
        msg(player, "Has expulsado a " + target.getName() + " de tu mundo.");
    }

    private void invites(Player player) {
        java.util.Set<UUID> owners = store.ownedWorlds(player.getUniqueId());
        msg(player, "Mundos a los que puedes entrar:");
        if (owners.isEmpty()) {
            player.sendMessage(ChatColor.GRAY + "  (ninguno) Espera a que alguien te invite.");
            return;
        }
        for (UUID owner : owners) {
            String name = store.ownerName(owner);
            if (name == null) name = owner.toString();
            player.sendMessage(ChatColor.AQUA + "  " + name + ChatColor.GRAY + " - /myworld join " + name);
        }
    }

    private void setSpawn(Player player) {
        World world = Bukkit.getWorld(worlds.worldName(player.getUniqueId()));
        if (world == null) world = worlds.loadOrCreate(player.getUniqueId(), player.getName());
        if (world == null) {
            msg(player, "No se pudo cargar tu mundo.");
            return;
        }
        int x = player.getLocation().getBlockX();
        int y = player.getLocation().getBlockY();
        int z = player.getLocation().getBlockZ();
        world.setSpawnLocation(x, y, z);
        msg(player, "Spawn de tu mundo actualizado.");
    }

    private void admin(Player player, String[] args) {
        if (!player.hasPermission("proxyworlds.admin")) {
            msg(player, "No tienes permiso de administracion.");
            return;
        }
        if (args.length < 2) {
            msg(player, "Uso: /myworld admin list|tp <dueno>|delete <dueno> confirm");
            return;
        }
        String action = args[1].toLowerCase();
        if (action.equals("list")) {
            msg(player, "Mundos privados:");
            for (UUID owner : store.allOwners()) {
                String name = store.ownerName(owner);
                if (name == null) name = owner.toString();
                World world = Bukkit.getWorld(worlds.worldName(owner));
                player.sendMessage(ChatColor.AQUA + "  " + name + ChatColor.GRAY + " - "
                        + (world == null ? "descargado" : "cargado") + " - "
                        + store.members(owner).size() + " invitados");
            }
            return;
        }
        if (args.length < 3) {
            msg(player, "Falta el nombre del dueno.");
            return;
        }
        UUID owner = resolveOwner(args[2]);
        if (owner == null) {
            msg(player, "No encuentro ese mundo.");
            return;
        }
        if (action.equals("tp")) {
            worlds.teleportToWorld(player, owner);
        } else if (action.equals("delete")) {
            if (args.length < 4 || !args[3].equalsIgnoreCase("confirm")) {
                msg(player, "Para borrar el mundo usa: /myworld admin delete " + args[2] + " confirm");
                return;
            }
            worlds.deleteWorld(owner);
            msg(player, "Mundo borrado.");
        } else {
            msg(player, "Accion de admin desconocida.");
        }
    }

    private UUID resolveOwner(String name) {
        Player online = Bukkit.getPlayerExact(name);
        if (online != null) return online.getUniqueId();
        return store.findOwnerByName(name);
    }

    private OfflinePlayer resolveTarget(String name) {
        Player online = Bukkit.getPlayerExact(name);
        if (online != null) return online;
        return Bukkit.getOfflinePlayer(name);
    }

    private void msg(Player player, String message) {
        player.sendMessage(ProxyPlayerWorlds.PREFIX + message);
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        if (!(sender instanceof Player)) return Collections.emptyList();
        Player player = (Player) sender;
        if (!player.hasPermission("proxyworlds.use")) return Collections.emptyList();
        if (!plugin.isAuthenticated(player)) return Collections.emptyList();
        if (args.length == 1) {
            return filter(SUBCOMMANDS, args[0]);
        }
        String sub = args[0].toLowerCase();
        if (args.length == 2) {
            if (sub.equals("admin")) {
                if (!player.hasPermission("proxyworlds.admin")) return Collections.emptyList();
                return filter(Arrays.asList("list", "tp", "delete"), args[1]);
            }
            if (sub.equals("join")) {
                List<String> names = new ArrayList<String>();
                for (UUID owner : store.ownedWorlds(player.getUniqueId())) {
                    String name = store.ownerName(owner);
                    if (name != null) names.add(name);
                }
                return filter(names, args[1]);
            }
            if (sub.equals("invite") || sub.equals("uninvite") || sub.equals("build")
                    || sub.equals("offline") || sub.equals("kick")) {
                List<String> names = new ArrayList<String>();
                for (Player online : Bukkit.getOnlinePlayers()) names.add(online.getName());
                for (WorldStore.Member member : store.members(player.getUniqueId()).values()) names.add(member.name);
                return filter(names, args[1]);
            }
        }
        if (args.length == 3 && (sub.equals("build") || sub.equals("offline"))) {
            return filter(Arrays.asList("on", "off"), args[2]);
        }
        if (args.length == 3 && sub.equals("admin")
                && (args[1].equalsIgnoreCase("tp") || args[1].equalsIgnoreCase("delete"))) {
            if (!player.hasPermission("proxyworlds.admin")) return Collections.emptyList();
            List<String> names = new ArrayList<String>();
            for (UUID owner : store.allOwners()) {
                String name = store.ownerName(owner);
                if (name != null) names.add(name);
            }
            return filter(names, args[2]);
        }
        return Collections.emptyList();
    }

    private List<String> filter(List<String> values, String prefix) {
        List<String> result = new ArrayList<String>();
        String lower = prefix == null ? "" : prefix.toLowerCase();
        for (String value : values) {
            if (value != null && value.toLowerCase().startsWith(lower)) result.add(value);
        }
        return result;
    }
}
