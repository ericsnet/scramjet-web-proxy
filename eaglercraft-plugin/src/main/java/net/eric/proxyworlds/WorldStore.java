package net.eric.proxyworlds;

import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.File;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

public class WorldStore {
    public static class Member {
        public final UUID uuid;
        public String name;
        public boolean build;
        public boolean offline;

        public Member(UUID uuid, String name, boolean build, boolean offline) {
            this.uuid = uuid;
            this.name = name;
            this.build = build;
            this.offline = offline;
        }
    }

    private final JavaPlugin plugin;
    private final File file;
    private final Map<UUID, Map<UUID, Member>> worlds = new HashMap<UUID, Map<UUID, Member>>();
    private final Map<UUID, String> ownerNames = new HashMap<UUID, String>();

    public WorldStore(JavaPlugin plugin) {
        this.plugin = plugin;
        this.file = new File(plugin.getDataFolder(), "data.yml");
        load();
    }

    private void load() {
        worlds.clear();
        ownerNames.clear();
        if (!file.exists()) return;
        YamlConfiguration yaml = YamlConfiguration.loadConfiguration(file);
        ConfigurationSection root = yaml.getConfigurationSection("worlds");
        if (root == null) return;
        for (String ownerKey : root.getKeys(false)) {
            UUID owner;
            try {
                owner = UUID.fromString(ownerKey);
            } catch (IllegalArgumentException ex) {
                continue;
            }
            ConfigurationSection section = root.getConfigurationSection(ownerKey);
            if (section == null) continue;
            ownerNames.put(owner, section.getString("name", ownerKey));
            Map<UUID, Member> members = new HashMap<UUID, Member>();
            ConfigurationSection memberRoot = section.getConfigurationSection("members");
            if (memberRoot != null) {
                for (String memberKey : memberRoot.getKeys(false)) {
                    UUID member;
                    try {
                        member = UUID.fromString(memberKey);
                    } catch (IllegalArgumentException ex) {
                        continue;
                    }
                    ConfigurationSection m = memberRoot.getConfigurationSection(memberKey);
                    if (m == null) continue;
                    members.put(member, new Member(
                            member,
                            m.getString("name", memberKey),
                            m.getBoolean("build", true),
                            m.getBoolean("offline", false)
                    ));
                }
            }
            worlds.put(owner, members);
        }
    }

    public void save() {
        try {
            if (!plugin.getDataFolder().exists() && !plugin.getDataFolder().mkdirs()) {
                plugin.getLogger().warning("No se pudo crear la carpeta del plugin.");
                return;
            }
            YamlConfiguration yaml = new YamlConfiguration();
            for (Map.Entry<UUID, Map<UUID, Member>> entry : worlds.entrySet()) {
                String base = "worlds." + entry.getKey();
                String name = ownerNames.get(entry.getKey());
                if (name != null) yaml.set(base + ".name", name);
                for (Member member : entry.getValue().values()) {
                    String path = base + ".members." + member.uuid;
                    yaml.set(path + ".name", member.name);
                    yaml.set(path + ".build", member.build);
                    yaml.set(path + ".offline", member.offline);
                }
            }
            File tmp = new File(file.getParentFile(), file.getName() + ".tmp");
            yaml.save(tmp);
            if (file.exists() && !file.delete()) {
                plugin.getLogger().warning("No se pudo reemplazar data.yml.");
                return;
            }
            if (!tmp.renameTo(file)) {
                plugin.getLogger().warning("No se pudo renombrar data.yml.tmp.");
            }
        } catch (IOException ex) {
            plugin.getLogger().warning("No se pudo guardar data.yml: " + ex.getMessage());
        }
    }

    public void ensureWorld(UUID owner, String ownerName) {
        if (!worlds.containsKey(owner)) worlds.put(owner, new HashMap<UUID, Member>());
        if (ownerName != null && ownerName.length() > 0) ownerNames.put(owner, ownerName);
        save();
    }

    public void setOwnerName(UUID owner, String ownerName) {
        ensureWorld(owner, ownerName);
    }

    public String ownerName(UUID owner) {
        return ownerNames.get(owner);
    }

    public UUID findOwnerByName(String name) {
        for (Map.Entry<UUID, String> entry : ownerNames.entrySet()) {
            if (entry.getValue() != null && entry.getValue().equalsIgnoreCase(name)) {
                return entry.getKey();
            }
        }
        return null;
    }

    public Map<UUID, Member> members(UUID owner) {
        Map<UUID, Member> members = worlds.get(owner);
        return members == null ? Collections.<UUID, Member>emptyMap() : members;
    }

    public Member member(UUID owner, UUID member) {
        Map<UUID, Member> members = worlds.get(owner);
        return members == null ? null : members.get(member);
    }

    public Member findMemberByName(UUID owner, String name) {
        for (Member member : members(owner).values()) {
            if (member.name != null && member.name.equalsIgnoreCase(name)) return member;
        }
        return null;
    }

    public boolean isMember(UUID owner, UUID member) {
        return member(owner, member) != null;
    }

    public boolean canBuild(UUID owner, UUID member) {
        Member m = member(owner, member);
        return m != null && m.build;
    }

    public boolean canOffline(UUID owner, UUID member) {
        Member m = member(owner, member);
        return m != null && m.offline;
    }

    public void addMember(UUID owner, UUID member, String memberName, boolean build, boolean offline) {
        if (!worlds.containsKey(owner)) worlds.put(owner, new HashMap<UUID, Member>());
        Map<UUID, Member> members = worlds.get(owner);
        Member existing = members.get(member);
        if (existing == null) {
            members.put(member, new Member(member, memberName, build, offline));
        } else {
            existing.name = memberName;
            existing.build = build;
            existing.offline = offline;
        }
        save();
    }

    public void removeMember(UUID owner, UUID member) {
        Map<UUID, Member> members = worlds.get(owner);
        if (members != null) {
            members.remove(member);
            save();
        }
    }

    public Set<UUID> ownedWorlds(UUID member) {
        Set<UUID> result = new HashSet<UUID>();
        for (Map.Entry<UUID, Map<UUID, Member>> entry : worlds.entrySet()) {
            if (entry.getValue().containsKey(member)) result.add(entry.getKey());
        }
        return result;
    }

    public Set<UUID> allOwners() {
        return new HashSet<UUID>(worlds.keySet());
    }

    public void deleteWorld(UUID owner) {
        worlds.remove(owner);
        ownerNames.remove(owner);
        save();
    }
}
