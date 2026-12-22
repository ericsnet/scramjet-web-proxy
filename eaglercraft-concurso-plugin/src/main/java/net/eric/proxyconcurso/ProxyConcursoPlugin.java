package net.eric.proxyconcurso;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.lax1dude.eaglercraft.backend.server.api.attribute.IAttributeKey;
import net.lax1dude.eaglercraft.backend.server.api.attribute.IAttributeManager;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.PlayerInventory;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.potion.PotionEffect;
import org.bukkit.potion.PotionEffectType;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

public class ProxyConcursoPlugin extends JavaPlugin implements CommandExecutor {
    private static final String KIND_STAFF = "staff";
    private static final String KIND_STAFF_PARTICIPANT = "staff-participant";
    private static final String KIND_PARTICIPANT = "participant";
    private static final String KIND_SPECTATOR = "spectator";

    private IAttributeKey<String> kindKey;
    private IAttributeKey<String> userKey;

    private final Map<String, String> pendingKinds = new HashMap<String, String>();
    private final Map<UUID, String> activeKinds = new HashMap<UUID, String>();
    private final Map<String, String> pendingUsers = new HashMap<String, String>();
    private final Map<UUID, String> activeUsers = new HashMap<UUID, String>();
    private final Map<UUID, GameMode> preReviewModes = new HashMap<UUID, GameMode>();
    private final Map<UUID, Long> lastDeathAt = new HashMap<UUID, Long>();
    private final Map<UUID, Boolean> pendingSpectator = new HashMap<UUID, Boolean>();
    private final Set<String> deathsThisRound = new HashSet<String>();
    private final Deque<JsonObject> events = new ArrayDeque<JsonObject>();

    private final String bootId = UUID.randomUUID().toString();
    private long seq = 0L;
    private long lastStateMtime = -1L;
    private JsonObject state = new JsonObject();
    private String lastRoundKey = "";
    private String lastStatus = "setup";
    private long lastKickSweep = 0L;
    private long lastLiveError = 0L;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        IAttributeManager manager = IAttributeManager.instance();
        kindKey = manager.initPrivateAttribute("proxyconcurso-kind", String.class);
        userKey = manager.initPrivateAttribute("proxyconcurso-user", String.class);
        getServer().getPluginManager().registerEvents(new ConcursoListener(this), this);
        if (getCommand("concurso") != null) {
            getCommand("concurso").setExecutor(this);
        }
        getServer().getScheduler().runTaskTimer(this, new Runnable() {
            @Override
            public void run() {
                tick();
            }
        }, 20L, 20L);
        getLogger().info("ProxyConcurso activo.");
    }

    public IAttributeKey<String> kindKey() {
        return kindKey;
    }

    public IAttributeKey<String> userKey() {
        return userKey;
    }

    public String gatewaySecret() {
        String env = System.getenv("EAGLER_GATEWAY_SECRET");
        if (env != null && env.trim().length() > 0) return env.trim();
        String configured = getConfig().getString("gateway-secret", "");
        return configured == null ? "" : configured.trim();
    }

    public boolean gatewayAuthorized(String provided) {
        String expected = gatewaySecret();
        if (expected.length() == 0) return true;
        if (provided == null) return false;
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8));
    }

    public void setPendingUser(String playerName, String user) {
        if (playerName == null || user == null) return;
        pendingUsers.put(playerName.toLowerCase(Locale.ROOT), user);
    }

    public String takeProxyUser(Player player) {
        String user = pendingUsers.remove(player.getName().toLowerCase(Locale.ROOT));
        if (user != null) activeUsers.put(player.getUniqueId(), user);
        return user;
    }

    public void setPendingKind(String playerName, String kind) {
        if (playerName == null) return;
        pendingKinds.put(playerName.toLowerCase(Locale.ROOT), normalizeKind(kind));
    }

    public String takeKind(Player player) {
        String kind = pendingKinds.remove(player.getName().toLowerCase(Locale.ROOT));
        if (kind == null) return null;
        kind = normalizeKind(kind);
        activeKinds.put(player.getUniqueId(), kind);
        return kind;
    }

    public String kindOf(Player player) {
        String kind = activeKinds.get(player.getUniqueId());
        if (kind == null) kind = normalizeKind(null);
        return kind;
    }

    public void forget(Player player) {
        activeKinds.remove(player.getUniqueId());
        activeUsers.remove(player.getUniqueId());
        preReviewModes.remove(player.getUniqueId());
        if (deathsThisRound.contains(player.getName().toLowerCase(Locale.ROOT))) {
            pendingSpectator.put(player.getUniqueId(), Boolean.TRUE);
        } else {
            pendingSpectator.remove(player.getUniqueId());
            lastDeathAt.remove(player.getUniqueId());
        }
    }

    private String normalizeKind(String value) {
        String kind = String.valueOf(value == null ? "" : value).toLowerCase(Locale.ROOT);
        if (KIND_STAFF.equals(kind)) return KIND_STAFF;
        if (KIND_STAFF_PARTICIPANT.equals(kind)) return KIND_STAFF_PARTICIPANT;
        if (KIND_PARTICIPANT.equals(kind)) return KIND_PARTICIPANT;
        if (KIND_SPECTATOR.equals(kind)) return KIND_SPECTATOR;
        return KIND_SPECTATOR;
    }

    private boolean isStaffKind(String kind) {
        return KIND_STAFF.equals(kind);
    }

    private boolean isProtectedKind(String kind) {
        return KIND_PARTICIPANT.equals(kind) || KIND_STAFF_PARTICIPANT.equals(kind);
    }

    private boolean isPlayingKind(String kind) {
        return KIND_PARTICIPANT.equals(kind) || KIND_STAFF_PARTICIPANT.equals(kind);
    }

    public boolean isProtected(Player player) {
        return isLive() && isProtectedKind(kindOf(player));
    }

    public boolean isInActiveMatch(Player player) {
        JsonObject match = currentMatchForPlayer(player);
        return match != null && isRoundActive(match);
    }

    public boolean isNoHeal(Player player) {
        JsonObject match = currentMatchForPlayer(player);
        if (match == null) return false;
        String modifier = string(match, "currentModifier", "");
        if ("no_heal".equals(modifier)) return true;
        JsonObject handicap = object(match, "handicap");
        return handicap != null
                && same(player.getName(), string(handicap, "player", ""))
                && "no_heal".equals(string(handicap, "modifier", ""));
    }

    public boolean canFight(Player attacker, Player victim) {
        JsonObject match = currentMatch();
        if (match == null || !isRoundActive(match)) return false;
        String a = string(match, "playerA", "");
        String b = string(match, "playerB", "");
        return (same(attacker.getName(), a) && same(victim.getName(), b))
                || (same(attacker.getName(), b) && same(victim.getName(), a));
    }

    public boolean isStaff(Player player) {
        return isStaffKind(kindOf(player));
    }

    public boolean isLive() {
        return "live".equals(status());
    }

    public String status() {
        return string(state, "status", "setup");
    }

    public JsonObject currentMatch() {
        String id = string(state, "currentMatchId", "");
        if (id.isEmpty()) return null;
        JsonArray matches = array(state, "matches");
        for (JsonElement element : matches) {
            if (!element.isJsonObject()) continue;
            JsonObject match = element.getAsJsonObject();
            if (id.equals(string(match, "id", ""))) return match;
        }
        return null;
    }

    public JsonArray matches() {
        return array(state, "matches");
    }

    public JsonObject format() {
        JsonObject format = object(state, "format");
        return format == null ? new JsonObject() : format;
    }

    public int roundMinutes() {
        JsonObject format = format();
        if (format.has("roundMinutes")) {
            try {
                return Math.max(1, format.get("roundMinutes").getAsInt());
            } catch (Exception ignored) {
            }
        }
        return 5;
    }

    public JsonObject currentMatchForPlayer(Player player) {
        JsonObject match = currentMatch();
        if (match == null) return null;
        if (same(player.getName(), string(match, "playerA", ""))) return match;
        if (same(player.getName(), string(match, "playerB", ""))) return match;
        return null;
    }

    public boolean same(String a, String b) {
        return String.valueOf(a == null ? "" : a).equalsIgnoreCase(String.valueOf(b == null ? "" : b));
    }

    private void tick() {
        readState();
        JsonObject match = currentMatch();
        String currentStatus = status();
        if ("live".equals(currentStatus)) {
            if (match != null) {
                String matchStatus = string(match, "status", "");
                if ("review".equals(matchStatus)) {
                    freeze(match);
                } else {
                    unfreeze(match);
                    String roundKey = string(match, "id", "") + ":" + integer(match, "currentRound", 0) + ":" + string(match, "roundStartedAt", "");
                    if (!roundKey.equals(lastRoundKey) && roundReady(match)) {
                        lastRoundKey = roundKey;
                        startRound(match);
                    }
                }
            } else {
                lastRoundKey = "";
            }
            ensureModes();
        } else {
            lastRoundKey = "";
            if (System.currentTimeMillis() - lastKickSweep > 5000L) {
                lastKickSweep = System.currentTimeMillis();
                sweepNonStaff();
            }
        }
        if (!currentStatus.equals(lastStatus)) {
            if ("finished".equals(currentStatus)) {
                sweepNonStaff();
            }
            lastStatus = currentStatus;
        }
        writeLive(match);
    }

    private void readState() {
        File file = new File(getConfig().getString("state-file", "/srv/webproxy-data/data/concurso.json"));
        if (!file.isFile()) {
            state = new JsonObject();
            lastStateMtime = -1L;
            return;
        }
        long mtime = file.lastModified();
        if (mtime == lastStateMtime && state != null && state.has("status")) return;
        lastStateMtime = mtime;
        try {
            String json = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            JsonElement parsed = new JsonParser().parse(json);
            state = parsed != null && parsed.isJsonObject() ? parsed.getAsJsonObject() : new JsonObject();
        } catch (Exception err) {
            getLogger().warning("No se pudo leer concurso.json: " + err.getMessage());
            state = new JsonObject();
        }
    }

    private void startRound(JsonObject match) {
        String matchStatus = string(match, "status", "");
        if (!"live".equals(matchStatus) && !"called".equals(matchStatus)) return;
        String modifier = string(match, "currentModifier", "");
        int round = Math.max(1, integer(match, "currentRound", 1));
        String playerA = string(match, "playerA", "");
        String playerB = string(match, "playerB", "");
        JsonObject handicap = object(match, "handicap");
        String handicapPlayer = handicap == null ? "" : string(handicap, "player", "");
        String handicapModifier = handicap == null ? "" : string(handicap, "modifier", "");
        deathsThisRound.clear();
        applyRoundPlayer(playerA, 1, modifier, handicapPlayer, handicapModifier);
        applyRoundPlayer(playerB, 2, modifier, handicapPlayer, handicapModifier);
        Player a = Bukkit.getPlayerExact(playerA);
        Player b = Bukkit.getPlayerExact(playerB);
        String label = modifierLabel(modifier);
        if (a != null) {
            a.sendMessage(ChatColor.GOLD + "[Torneo Pvp] " + ChatColor.YELLOW + "Asalto " + round
                    + (label.isEmpty() ? "" : " · " + label));
        }
        if (b != null) {
            b.sendMessage(ChatColor.GOLD + "[Torneo Pvp] " + ChatColor.YELLOW + "Asalto " + round
                    + (label.isEmpty() ? "" : " · " + label));
        }
        addEvent("round", playerA + " vs " + playerB, "Asalto " + round + (label.isEmpty() ? "" : " · " + label));
    }

    private void applyRoundPlayer(String name, int slot, String modifier, String handicapPlayer, String handicapModifier) {
        if (name == null || name.isEmpty()) return;
        Player player = Bukkit.getPlayerExact(name);
        if (player == null) return;
        pendingSpectator.remove(player.getUniqueId());
        resetPlayer(player);
        player.setGameMode(GameMode.SURVIVAL);
        player.teleport(arenaPoint(slot));
        applyKit(player, name);
        applyModifier(player, modifier);
        if (same(player.getName(), handicapPlayer)) {
            applyModifier(player, handicapModifier);
        }
        player.setFoodLevel(20);
        player.setSaturation(20f);
    }

    private void ensureModes() {
        for (Player player : Bukkit.getOnlinePlayers()) {
            String kind = kindOf(player);
            if (KIND_STAFF.equals(kind)) {
                if (player.getGameMode() != GameMode.CREATIVE && !"review".equals(matchStatus())) {
                    player.setGameMode(GameMode.CREATIVE);
                }
                continue;
            }
            if (KIND_SPECTATOR.equals(kind)) {
                if (player.getGameMode() != GameMode.SPECTATOR) player.setGameMode(GameMode.SPECTATOR);
                continue;
            }
            JsonObject match = currentMatchForPlayer(player);
            if (match == null) {
                if (player.getGameMode() != GameMode.SURVIVAL && player.getGameMode() != GameMode.SPECTATOR) {
                    player.setGameMode(GameMode.SURVIVAL);
                }
                continue;
            }
            String matchStatus = string(match, "status", "");
            if ("review".equals(matchStatus)) {
                if (player.getGameMode() != GameMode.SPECTATOR) player.setGameMode(GameMode.SPECTATOR);
            } else if (player.getGameMode() == GameMode.SPECTATOR && !pendingSpectator.containsKey(player.getUniqueId())) {
                player.setGameMode(GameMode.SURVIVAL);
            }
            if (isProtectedKind(kind) && isRoundActive(match)) {
                Location arena = arenaPoint(same(player.getName(), string(match, "playerA", "")) ? 1 : 2);
                if (arena != null && outsideArena(player.getLocation(), 8.0D)) {
                    player.teleport(arena);
                }
            }
        }
    }

    private String matchStatus() {
        JsonObject match = currentMatch();
        return match == null ? "" : string(match, "status", "");
    }

    private boolean isRoundActive(JsonObject match) {
        String started = string(match, "roundStartedAt", "");
        return !started.isEmpty() && ("live".equals(string(match, "status", "")) || "called".equals(string(match, "status", "")));
    }

    private boolean roundReady(JsonObject match) {
        String started = string(match, "roundStartedAt", "");
        if (started.isEmpty()) return false;
        try {
            return Instant.parse(started).toEpochMilli() <= System.currentTimeMillis() + 1000L;
        } catch (Exception ignored) {
            return true;
        }
    }

    private void freeze(JsonObject match) {
        for (String name : new String[]{string(match, "playerA", ""), string(match, "playerB", "")}) {
            Player player = Bukkit.getPlayerExact(name);
            if (player == null) continue;
            if (!preReviewModes.containsKey(player.getUniqueId())) {
                preReviewModes.put(player.getUniqueId(), player.getGameMode());
                player.setGameMode(GameMode.SPECTATOR);
                player.sendMessage(ChatColor.RED + "[VAR] Combate en pausa. Espera la decisión del staff.");
            }
        }
    }

    private void unfreeze(JsonObject match) {
        if (preReviewModes.isEmpty()) return;
        for (String name : new String[]{string(match, "playerA", ""), string(match, "playerB", "")}) {
            Player player = Bukkit.getPlayerExact(name);
            if (player == null) continue;
            GameMode previous = preReviewModes.remove(player.getUniqueId());
            if (previous != null) player.setGameMode(previous == GameMode.SPECTATOR ? GameMode.SURVIVAL : previous);
            player.teleport(arenaPoint(same(player.getName(), string(match, "playerA", "")) ? 1 : 2));
        }
    }

    private void resetPlayer(Player player) {
        PlayerInventory inventory = player.getInventory();
        inventory.clear();
        inventory.setHelmet(null);
        inventory.setChestplate(null);
        inventory.setLeggings(null);
        inventory.setBoots(null);
        for (PotionEffect effect : new ArrayList<PotionEffect>(player.getActivePotionEffects())) {
            player.removePotionEffect(effect.getType());
        }
        player.setFireTicks(0);
        player.setFallDistance(0f);
        player.setMaxHealth(20.0D);
        player.setHealth(20.0D);
        player.setFoodLevel(20);
        player.setSaturation(20f);
        player.setExhaustion(0f);
        player.setWalkSpeed(0.2f);
        player.setFlySpeed(0.1f);
    }

    private JsonObject participant(String name) {
        JsonArray participants = array(state, "participants");
        for (JsonElement element : participants) {
            if (!element.isJsonObject()) continue;
            JsonObject participant = element.getAsJsonObject();
            if (same(string(participant, "username", ""), name)) return participant;
        }
        return null;
    }

    private void applyKit(Player player, String name) {
        JsonObject participant = participant(name);
        JsonObject kit = participant == null ? null : object(participant, "kit");
        if (kit == null) {
            giveBaseKit(player);
            return;
        }
        PlayerInventory inv = player.getInventory();
        inv.clear();
        clearArmor(player);
        setArmor(inv, "helmet", string(kit, "helmet", ""));
        setArmor(inv, "chestplate", string(kit, "chestplate", ""));
        setArmor(inv, "leggings", string(kit, "leggings", ""));
        setArmor(inv, "boots", string(kit, "boots", ""));
        JsonArray items = array(kit, "items");
        for (JsonElement element : items) {
            if (!element.isJsonObject()) continue;
            JsonObject item = element.getAsJsonObject();
            Material material = Material.matchMaterial(string(item, "material", ""));
            if (material == null || material == Material.AIR) continue;
            int amount = Math.max(1, Math.min(64, integer(item, "amount", 1)));
            inv.addItem(new ItemStack(material, amount));
        }
    }

    private void setArmor(PlayerInventory inv, String slot, String materialName) {
        Material material = Material.matchMaterial(materialName);
        if (material == null || material == Material.AIR) return;
        ItemStack item = new ItemStack(material);
        if ("helmet".equals(slot)) {
            inv.setHelmet(item);
        } else if ("chestplate".equals(slot)) {
            inv.setChestplate(item);
        } else if ("leggings".equals(slot)) {
            inv.setLeggings(item);
        } else if ("boots".equals(slot)) {
            inv.setBoots(item);
        }
    }

    private void giveBaseKit(Player player) {
        PlayerInventory inv = player.getInventory();
        inv.addItem(new ItemStack(Material.IRON_SWORD));
        inv.addItem(new ItemStack(Material.BOW));
        inv.addItem(new ItemStack(Material.ARROW, 16));
        inv.setHelmet(new ItemStack(Material.IRON_HELMET));
        inv.setChestplate(new ItemStack(Material.IRON_CHESTPLATE));
        inv.setLeggings(new ItemStack(Material.IRON_LEGGINGS));
        inv.setBoots(new ItemStack(Material.IRON_BOOTS));
        inv.addItem(new ItemStack(Material.COOKED_BEEF, 8));
    }

    private void applyModifier(Player player, String id) {
        if (id == null || id.isEmpty()) return;
        int duration = roundMinutes() * 60 * 20;
        if ("speed1".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.SPEED, duration, 0));
        else if ("speed2".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.SPEED, duration, 1));
        else if ("jump1".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.JUMP, duration, 0));
        else if ("jump2".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.JUMP, duration, 1));
        else if ("blindness".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.BLINDNESS, duration, 0));
        else if ("slowness".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.SLOW, duration, 0));
        else if ("weakness".equals(id)) player.addPotionEffect(new PotionEffect(PotionEffectType.WEAKNESS, duration, 0));
        else if ("no_armor".equals(id)) clearArmor(player);
        else if ("bow_only".equals(id)) {
            player.getInventory().clear();
            player.getInventory().addItem(new ItemStack(Material.BOW));
            player.getInventory().addItem(new ItemStack(Material.ARROW, 32));
            player.getInventory().setHelmet(new ItemStack(Material.LEATHER_HELMET));
            player.getInventory().setChestplate(new ItemStack(Material.LEATHER_CHESTPLATE));
        } else if ("wood_sword".equals(id)) {
            player.getInventory().clear();
            player.getInventory().addItem(new ItemStack(Material.WOOD_SWORD));
            player.getInventory().setHelmet(new ItemStack(Material.LEATHER_HELMET));
            player.getInventory().setChestplate(new ItemStack(Material.LEATHER_CHESTPLATE));
        } else if ("double_health".equals(id)) {
            player.setMaxHealth(40.0D);
            player.setHealth(40.0D);
        } else if ("half_health".equals(id)) {
            player.setMaxHealth(20.0D);
            player.setHealth(10.0D);
        } else if ("random_kit".equals(id)) {
            randomKit(player);
        }
    }

    private void clearArmor(Player player) {
        PlayerInventory inv = player.getInventory();
        inv.setHelmet(null);
        inv.setChestplate(null);
        inv.setLeggings(null);
        inv.setBoots(null);
    }

    private void randomKit(Player player) {
        int pick = ThreadLocalRandom.current().nextInt(4);
        PlayerInventory inv = player.getInventory();
        inv.clear();
        if (pick == 0) {
            giveBaseKit(player);
        } else if (pick == 1) {
            inv.addItem(new ItemStack(Material.BOW));
            inv.addItem(new ItemStack(Material.ARROW, 32));
            inv.setHelmet(new ItemStack(Material.LEATHER_HELMET));
            inv.setChestplate(new ItemStack(Material.LEATHER_CHESTPLATE));
            inv.setLeggings(new ItemStack(Material.LEATHER_LEGGINGS));
            inv.setBoots(new ItemStack(Material.LEATHER_BOOTS));
        } else if (pick == 2) {
            inv.addItem(new ItemStack(Material.STONE_SWORD));
            inv.addItem(new ItemStack(Material.GOLDEN_APPLE, 2));
            inv.setHelmet(new ItemStack(Material.IRON_HELMET));
            inv.setChestplate(new ItemStack(Material.IRON_CHESTPLATE));
            inv.setLeggings(new ItemStack(Material.IRON_LEGGINGS));
            inv.setBoots(new ItemStack(Material.IRON_BOOTS));
        } else {
            inv.addItem(new ItemStack(Material.DIAMOND_SWORD));
            inv.addItem(new ItemStack(Material.COOKED_BEEF, 4));
        }
    }

    private String modifierLabel(String id) {
        if (id == null) return "";
        if ("speed1".equals(id)) return "Velocidad I";
        if ("speed2".equals(id)) return "Velocidad II";
        if ("jump1".equals(id)) return "Salto I";
        if ("jump2".equals(id)) return "Salto II";
        if ("blindness".equals(id)) return "Ceguera";
        if ("slowness".equals(id)) return "Lentitud";
        if ("weakness".equals(id)) return "Debilidad";
        if ("no_armor".equals(id)) return "Sin armadura";
        if ("bow_only".equals(id)) return "Solo arco";
        if ("wood_sword".equals(id)) return "Solo espada de madera";
        if ("double_health".equals(id)) return "Doble vida";
        if ("half_health".equals(id)) return "Media vida";
        if ("no_heal".equals(id)) return "Sin curación";
        if ("random_kit".equals(id)) return "Kit aleatorio";
        return id;
    }

    public void recordDeath(Player player) {
        JsonObject match = currentMatchForPlayer(player);
        if (!isLive() || match == null) return;
        lastDeathAt.put(player.getUniqueId(), System.currentTimeMillis());
        deathsThisRound.add(player.getName().toLowerCase(Locale.ROOT));
        pendingSpectator.put(player.getUniqueId(), Boolean.TRUE);
        addEvent("death", player.getName(), "Muere en el asalto " + integer(match, "currentRound", 1));
    }

    public void recordQuit(Player player) {
        if (isLive()) addEvent("quit", player.getName(), "Se desconecta");
    }

    public void recordJoin(Player player) {
        if (isLive()) addEvent("join", player.getName(), "Entra al servidor");
    }

    private void addEvent(String type, String player, String detail) {
        JsonObject event = new JsonObject();
        event.addProperty("at", Instant.now().toString());
        event.addProperty("type", type);
        event.addProperty("player", player == null ? "" : player);
        event.addProperty("detail", detail == null ? "" : detail);
        events.addLast(event);
        while (events.size() > 100) events.removeFirst();
    }

    private void writeLive(JsonObject match) {
        String path = getConfig().getString("live-file", "/srv/webproxy-data/data/concurso-live/live.json");
        try {
            JsonObject root = new JsonObject();
            root.addProperty("bootId", bootId);
            root.addProperty("seq", ++seq);
            root.addProperty("at", Instant.now().toString());
            root.addProperty("serverOnline", true);
            root.addProperty("matchId", match == null ? "" : string(match, "id", ""));
            root.addProperty("round", match == null ? 0 : integer(match, "currentRound", 0));
            root.addProperty("roundStartedAt", match == null ? "" : string(match, "roundStartedAt", ""));
            root.addProperty("possibleDraw", possibleDraw(match));
            JsonObject players = new JsonObject();
            for (Player player : Bukkit.getOnlinePlayers()) {
                JsonObject entry = new JsonObject();
                entry.addProperty("online", true);
                entry.addProperty("inTournament", true);
                entry.addProperty("kind", kindOf(player));
                entry.addProperty("gamemode", player.getGameMode().name().toLowerCase(Locale.ROOT));
                entry.addProperty("health", player.getHealth());
                entry.addProperty("alive", player.getGameMode() != GameMode.SPECTATOR && player.getHealth() > 0);
                entry.addProperty("inArena", isInArena(player));
                entry.addProperty("x", player.getLocation().getX());
                entry.addProperty("y", player.getLocation().getY());
                entry.addProperty("z", player.getLocation().getZ());
                entry.addProperty("yaw", player.getLocation().getYaw());
                entry.addProperty("pitch", player.getLocation().getPitch());
                Long death = lastDeathAt.get(player.getUniqueId());
                entry.addProperty("lastDeathAt", death == null ? "" : Instant.ofEpochMilli(death).toString());
                players.add(player.getName(), entry);
            }
            root.add("players", players);
            JsonArray eventArray = new JsonArray();
            for (JsonObject event : events) eventArray.add(event);
            root.add("events", eventArray);
            File file = new File(path);
            File parent = file.getParentFile();
            if (parent != null && !parent.isDirectory()) parent.mkdirs();
            File tmp = new File(file.getPath() + ".tmp");
            Files.write(tmp.toPath(), root.toString().getBytes(StandardCharsets.UTF_8));
            try {
                Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (Exception ignored) {
                Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (Exception err) {
            long now = System.currentTimeMillis();
            if (now - lastLiveError > 60000L) {
                lastLiveError = now;
                getLogger().warning("No se pudo escribir live.json: " + err.getMessage());
            }
        }
    }

    private boolean possibleDraw(JsonObject match) {
        if (match == null) return false;
        String a = string(match, "playerA", "").toLowerCase(Locale.ROOT);
        String b = string(match, "playerB", "").toLowerCase(Locale.ROOT);
        return !a.isEmpty() && !b.isEmpty() && deathsThisRound.contains(a) && deathsThisRound.contains(b);
    }

    private boolean isInArena(Player player) {
        JsonObject bounds = object(state, "arena");
        Location reference = arenaPoint(1);
        if (bounds != null && reference != null && player.getWorld().equals(reference.getWorld())) {
            double x = player.getLocation().getX();
            double z = player.getLocation().getZ();
            double minX = number(bounds, "minX", -25.0D);
            double maxX = number(bounds, "maxX", 25.0D);
            double minZ = number(bounds, "minZ", -25.0D);
            double maxZ = number(bounds, "maxZ", 25.0D);
            if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true;
        }
        Location one = arenaPoint(1);
        Location two = arenaPoint(2);
        double radius = arenaRadius();
        return (one != null && player.getWorld().equals(one.getWorld()) && player.getLocation().distanceSquared(one) <= radius * radius)
                || (two != null && player.getWorld().equals(two.getWorld()) && player.getLocation().distanceSquared(two) <= radius * radius);
    }

    private boolean outsideArena(Location location, double margin) {
        JsonObject bounds = object(state, "arena");
        Location reference = arenaPoint(1);
        if (bounds == null || reference == null || !location.getWorld().equals(reference.getWorld())) {
            return location.distanceSquared(reference) > Math.pow(arenaRadius() + margin, 2);
        }
        double minX = number(bounds, "minX", -25.0D) - margin;
        double maxX = number(bounds, "maxX", 25.0D) + margin;
        double minZ = number(bounds, "minZ", -25.0D) - margin;
        double maxZ = number(bounds, "maxZ", 25.0D) + margin;
        return location.getX() < minX || location.getX() > maxX || location.getZ() < minZ || location.getZ() > maxZ;
    }

    private double arenaRadius() {
        return Math.max(8.0D, getConfig().getDouble("arena-radius", 45.0D));
    }

    private void sweepNonStaff() {
        for (Player player : Bukkit.getOnlinePlayers()) {
            String kind = kindOf(player);
            if (KIND_STAFF.equals(kind) || KIND_STAFF_PARTICIPANT.equals(kind)) continue;
            player.kickPlayer("El torneo no está en directo o ha terminado.");
        }
    }

    public void onJoin(Player player) {
        String kind = takeKind(player);
        String proxyUser = takeProxyUser(player);
        if (kind == null || proxyUser == null || !same(player.getName(), proxyUser)) {
            player.kickPlayer("Entra desde el Proxy Web.");
            return;
        }
        if (!isLive() && !KIND_STAFF.equals(kind) && !KIND_STAFF_PARTICIPANT.equals(kind)) {
            player.kickPlayer("El torneo aún no ha empezado.");
            return;
        }
        if (KIND_STAFF.equals(kind) || (!isLive() && KIND_STAFF_PARTICIPANT.equals(kind))) {
            player.setGameMode(GameMode.CREATIVE);
            player.teleport(lobby());
        } else if (KIND_SPECTATOR.equals(kind)) {
            player.setGameMode(GameMode.SPECTATOR);
            player.teleport(lobby());
        } else {
            player.setGameMode(GameMode.SURVIVAL);
            player.teleport(lobby());
            JsonObject match = currentMatchForPlayer(player);
            if (match != null && isRoundActive(match)) {
                if (deathsThisRound.contains(player.getName().toLowerCase(Locale.ROOT))) {
                    pendingSpectator.put(player.getUniqueId(), Boolean.TRUE);
                    player.setGameMode(GameMode.SPECTATOR);
                    player.teleport(lobby());
                    player.sendMessage(ChatColor.RED + "[Torneo Pvp] " + ChatColor.YELLOW
                            + "Ya moriste en este asalto. Esperas como espectador hasta el proximo asalto.");
                } else {
                    int slot = same(player.getName(), string(match, "playerA", "")) ? 1 : 2;
                    JsonObject handicap = object(match, "handicap");
                    applyRoundPlayer(
                            player.getName(),
                            slot,
                            string(match, "currentModifier", ""),
                            handicap == null ? "" : string(handicap, "player", ""),
                            handicap == null ? "" : string(handicap, "modifier", "")
                    );
                }
            }
        }
        recordJoin(player);
    }

    public Location lobby() {
        return location("lobby");
    }

    public Location arenaPoint(int slot) {
        return location(slot == 1 ? "arena.one" : "arena.two");
    }

    private Location location(String prefix) {
        String worldName = getConfig().getString(prefix + ".world", "world");
        World world = Bukkit.getWorld(worldName);
        if (world == null && !Bukkit.getWorlds().isEmpty()) world = Bukkit.getWorlds().get(0);
        if (world == null) return null;
        return new Location(
                world,
                getConfig().getDouble(prefix + ".x", 0.5D),
                getConfig().getDouble(prefix + ".y", 5.0D),
                getConfig().getDouble(prefix + ".z", 0.5D),
                (float) getConfig().getDouble(prefix + ".yaw", 0.0D),
                (float) getConfig().getDouble(prefix + ".pitch", 0.0D)
        );
    }

    private void saveLocation(String prefix, Location location) {
        getConfig().set(prefix + ".world", location.getWorld().getName());
        getConfig().set(prefix + ".x", location.getX());
        getConfig().set(prefix + ".y", location.getY());
        getConfig().set(prefix + ".z", location.getZ());
        getConfig().set(prefix + ".yaw", location.getYaw());
        getConfig().set(prefix + ".pitch", location.getPitch());
        saveConfig();
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!sender.hasPermission("proxyconcurso.staff")) {
            sender.sendMessage(ChatColor.RED + "No tienes permiso para usar el torneo.");
            return true;
        }
        if (args.length == 0 || "status".equalsIgnoreCase(args[0])) {
            JsonObject match = currentMatch();
            sender.sendMessage(ChatColor.GOLD + "Torneo Pvp · " + ChatColor.WHITE + status());
            sender.sendMessage(ChatColor.GRAY + "Combate actual: " + ChatColor.WHITE
                    + (match == null ? "ninguno" : string(match, "playerA", "") + " vs " + string(match, "playerB", "")));
            sender.sendMessage(ChatColor.GRAY + "Arena 1: " + ChatColor.WHITE + formatLocation(arenaPoint(1)));
            sender.sendMessage(ChatColor.GRAY + "Arena 2: " + ChatColor.WHITE + formatLocation(arenaPoint(2)));
            return true;
        }
        if ("setarena".equalsIgnoreCase(args[0]) && args.length >= 2) {
            if (!sender.hasPermission("proxyconcurso.manage")) {
                sender.sendMessage(ChatColor.RED + "Solo admin/creador.");
                return true;
            }
            if (!(sender instanceof Player)) {
                sender.sendMessage("Solo un jugador puede fijar la arena.");
                return true;
            }
            Player player = (Player) sender;
            if ("1".equals(args[1])) saveLocation("arena.one", player.getLocation());
            else if ("2".equals(args[1])) saveLocation("arena.two", player.getLocation());
            else {
                sender.sendMessage(ChatColor.RED + "Uso: /concurso setarena 1|2");
                return true;
            }
            sender.sendMessage(ChatColor.GREEN + "Punto de arena guardado.");
            return true;
        }
        if ("setlobby".equalsIgnoreCase(args[0])) {
            if (!sender.hasPermission("proxyconcurso.manage") || !(sender instanceof Player)) {
                sender.sendMessage(ChatColor.RED + "Solo admin/creador desde el juego.");
                return true;
            }
            saveLocation("lobby", ((Player) sender).getLocation());
            sender.sendMessage(ChatColor.GREEN + "Lobby guardado.");
            return true;
        }
        if ("reload".equalsIgnoreCase(args[0])) {
            reloadConfig();
            lastStateMtime = -1L;
            sender.sendMessage(ChatColor.GREEN + "ProxyConcurso recargado.");
            return true;
        }
        sender.sendMessage(ChatColor.YELLOW + "Uso: /concurso status | setarena 1|2 | setlobby | reload");
        return true;
    }

    private String formatLocation(Location location) {
        if (location == null) return "sin configurar";
        return location.getWorld().getName() + " " + Math.round(location.getX()) + ","
                + Math.round(location.getY()) + "," + Math.round(location.getZ());
    }

    private double number(JsonObject object, String key, double fallback) {
        if (object == null || !object.has(key) || object.get(key).isJsonNull()) return fallback;
        try {
            return object.get(key).getAsDouble();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private String string(JsonObject object, String key, String fallback) {
        if (object == null || !object.has(key) || object.get(key).isJsonNull()) return fallback;
        try {
            return object.get(key).getAsString();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private int integer(JsonObject object, String key, int fallback) {
        if (object == null || !object.has(key) || object.get(key).isJsonNull()) return fallback;
        try {
            return object.get(key).getAsInt();
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private JsonArray array(JsonObject object, String key) {
        if (object == null || !object.has(key) || !object.get(key).isJsonArray()) return new JsonArray();
        return object.getAsJsonArray(key);
    }

    private JsonObject object(JsonObject object, String key) {
        if (object == null || !object.has(key) || !object.get(key).isJsonObject()) return null;
        return object.getAsJsonObject(key);
    }
}
