package net.eric.proxyroles;

import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.entity.Player;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class RoleCommand implements CommandExecutor, TabCompleter {
    private final ProxyRolesPlugin plugin;
    private static final List<String> ACTIONS = Arrays.asList("set", "who", "list", "reload", "help");
    private static final List<String> ROLES = Arrays.asList("user", "mod", "admin", "creator");

    public RoleCommand(ProxyRolesPlugin plugin) {
        this.plugin = plugin;
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!sender.hasPermission("proxyroles.manage")) {
            sender.sendMessage(ChatColor.RED + "No tienes permiso para gestionar roles.");
            return true;
        }
        if (args.length == 0 || args[0].equalsIgnoreCase("help")) {
            sender.sendMessage(ChatColor.AQUA + "/proxyrole set <jugador> <user|mod|admin|creator>");
            sender.sendMessage(ChatColor.AQUA + "/proxyrole who <jugador>");
            sender.sendMessage(ChatColor.AQUA + "/proxyrole list");
            sender.sendMessage(ChatColor.AQUA + "/proxyrole reload");
            return true;
        }
        String action = args[0].toLowerCase();
        if (action.equals("reload")) {
            plugin.reloadConfig();
            sender.sendMessage(ChatColor.GREEN + "Configuracion de roles recargada.");
            return true;
        }
        if (action.equals("list")) {
            sender.sendMessage(ChatColor.AQUA + "Roles disponibles:");
            for (String role : ROLES) {
                String prefix = ChatColor.translateAlternateColorCodes(
                        '&', plugin.getConfig().getString("roles." + role + ".prefix", "")
                );
                sender.sendMessage("  " + prefix + role);
            }
            return true;
        }
        if (args.length < 2) {
            sender.sendMessage(ChatColor.RED + "Falta el jugador.");
            return true;
        }
        Player target = Bukkit.getPlayerExact(args[1]);
        if (target == null) {
            sender.sendMessage(ChatColor.RED + "Ese jugador no esta conectado.");
            return true;
        }
        if (action.equals("who")) {
            sender.sendMessage(ChatColor.GRAY + target.getName() + " tiene el rol "
                    + ChatColor.WHITE + plugin.roleOf(target) + ChatColor.GRAY + ".");
            return true;
        }
        if (action.equals("set")) {
            if (args.length < 3) {
                sender.sendMessage(ChatColor.RED + "Uso: /proxyrole set <jugador> <rol>");
                return true;
            }
            String role = plugin.normalizeRole(args[2]);
            int senderRank = sender instanceof Player
                    ? ProxyRolesPlugin.roleRank(plugin.roleOf((Player) sender)) : 3;
            String targetRole = plugin.roleOf(target);
            if (senderRank < 3 && ("creator".equals(role)
                    || "creator".equals(targetRole) || "admin".equals(targetRole))) {
                sender.sendMessage(ChatColor.RED + "Solo el rol creator puede asignar creator o modificar a un admin/creator.");
                return true;
            }
            if (senderRank < 3 && (senderRank <= ProxyRolesPlugin.roleRank(targetRole)
                    || senderRank <= ProxyRolesPlugin.roleRank(role))) {
                sender.sendMessage(ChatColor.RED + "Tu rol no supera al del jugador ni al rol asignado.");
                return true;
            }
            plugin.setManualRole(target.getUniqueId(), role);
            plugin.applyRole(target, role);
            sender.sendMessage(ChatColor.GREEN + "Rol de " + target.getName() + " cambiado a " + role + ".");
            return true;
        }
        sender.sendMessage(ChatColor.RED + "Accion desconocida. Usa /proxyrole help.");
        return true;
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        if (args.length == 1) return filter(ACTIONS, args[0]);
        if (args.length == 2 && !args[0].equalsIgnoreCase("list") && !args[0].equalsIgnoreCase("reload")) {
            List<String> names = new ArrayList<String>();
            for (Player player : Bukkit.getOnlinePlayers()) names.add(player.getName());
            return filter(names, args[1]);
        }
        if (args.length == 3 && args[0].equalsIgnoreCase("set")) {
            return filter(ROLES, args[2]);
        }
        return Collections.emptyList();
    }

    private List<String> filter(List<String> values, String prefix) {
        List<String> result = new ArrayList<String>();
        String lower = prefix == null ? "" : prefix.toLowerCase();
        for (String value : values) {
            if (value.toLowerCase().startsWith(lower)) result.add(value);
        }
        return result;
    }
}
