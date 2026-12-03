using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace LontraxAddons;

/// <summary>Kills without /reload: the game writes Logs\WoWCombatLog-*.txt to disk every 5 minutes (measured on WoW Forever).
/// Only what happened after the last save of the addon is added on top of it, so nothing counts twice;
/// the next /reload replaces these rows with the addon's own (which know class, race and level).
/// Rule (same as the addon): I damaged the enemy player and they died within 60 s = my kill.</summary>
static class CombatLog
{
    const double HitWindow = 60, SameDeath = 10, KillerWindow = 20, MultiWindow = 120;
    const int Mine = 0x1, Friendly = 0x10; // a hunter is "neutral" for a moment after Feign Death, so: not friendly = enemy
    static readonly string[] Ranks = { "comum", "incomum", "rara", "epica", "lendaria" };

    sealed record Ev(string Me, double T, bool Death, string Guid, string Name, string? Zone, string? Spell);

    /// <summary>Reading position and memory of one log file (only the new bytes are read each time).</summary>
    sealed class State
    {
        public long Offset;
        public Match? Last; // date of the newest line
        public string? Zone;
        public readonly Dictionary<string, (double t, string spell)> Hits = new();      // "me|enemy" -> my last damage
        public readonly Dictionary<string, (double t, string guid, string name, string spell)> Hurt = new(); // me -> last player that hit me
        public readonly Dictionary<string, double> Dead = new();
        public readonly HashSet<string> Finishers = new(); // enemies whose killing blow was mine and is still to be read
        public readonly List<Ev> Events = new();
    }

    static readonly Dictionary<string, State> files = new(StringComparer.OrdinalIgnoreCase);
    static readonly object gate = new();

    static string? LogDir(string? addOnsPath)
    {
        if (string.IsNullOrEmpty(addOnsPath)) return null;
        var flavor = Directory.GetParent(addOnsPath)?.Parent?.FullName;
        var dir = flavor == null ? null : Path.Combine(flavor, "Logs");
        return dir != null && Directory.Exists(dir) ? dir : null;
    }

    /// <summary>Adds the kills and deaths after each character's last save. Returns the time of the newest log line (null = nothing newer than the save).</summary>
    public static DateTime? Apply(string? addOnsPath, List<object?> chars)
    {
        try
        {
            var dir = LogDir(addOnsPath);
            var mine = chars.OfType<Dictionary<string, object?>>().Where(c => c.GetValueOrDefault("guid") is string).ToList();
            if (dir == null || mine.Count == 0) return null;
            lock (gate)
            {
                var newestSave = DateTimeOffset.FromUnixTimeSeconds((long)mine.Max(c => Num(c, "atualizado"))).LocalDateTime;
                DateTime? written = null;
                var events = new List<Ev>();
                foreach (var path in Directory.GetFiles(dir, "WoWCombatLog*.txt"))
                {
                    // the folder listing can stay at 0 bytes / old date while the game holds the file: ask the file itself
                    if (File.GetLastWriteTime(path) < newestSave.AddDays(-2)) continue;
                    if (!files.TryGetValue(path, out var st)) files[path] = st = new State();
                    ReadNew(path, st);
                    if (st.Events.Count > 0) events.AddRange(st.Events);
                    if (files[path].Last is not { } last) continue;
                    var w = DateTimeOffset.FromUnixTimeMilliseconds((long)(Time(last) * 1000)).LocalDateTime;
                    if (w > newestSave && (written == null || w > written)) written = w;
                }
                foreach (var c in mine)
                {
                    var guid = (string)c["guid"]!;
                    var saved = Num(c, "atualizado");
                    foreach (var e in events.Where(e => e.Me == guid && e.T > saved).OrderBy(e => e.T)) Add(c, e);
                }
                return written;
            }
        }
        catch { return null; } // never break the Kills tab because of the log
    }

    static void ReadNew(string path, State st)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (fs.Length < st.Offset) { files[path] = new State(); return; } // file restarted: read again next time
        if (fs.Length == st.Offset) return;
        fs.Seek(st.Offset, SeekOrigin.Begin);
        var line = new List<byte>(512);
        var buf = new byte[1 << 16];
        int n;
        long pos = st.Offset;
        while ((n = fs.Read(buf, 0, buf.Length)) > 0)
            for (var i = 0; i < n; i++)
            {
                pos++;
                if (buf[i] != (byte)'\n') { line.Add(buf[i]); continue; }
                Line(Encoding.UTF8.GetString(line.ToArray()).TrimEnd('\r'), st);
                line.Clear();
                st.Offset = pos; // a half-written last line stays for the next read
            }
    }

    static readonly Regex Stamp = new(@"^(\d+/\d+/\d{4} \d+:\d\d:\d\d\.\d+)([+-]\d+(?:\.\d+)?)?  ", RegexOptions.Compiled);

    static void Line(string line, State st)
    {
        var m = Stamp.Match(line);
        if (!m.Success) return;
        st.Last = m;
        var f = Fields(line, m.Length, 11);
        var ev = f[0];
        if (ev is "MAP_CHANGE" or "ZONE_CHANGE") { if (f.Count > 2 && f[2] != "") st.Zone = f[2]; return; }
        var damage = ev.EndsWith("_DAMAGE") || ev.EndsWith("_DAMAGE_LANDED") || ev == "DAMAGE_SHIELD" || ev == "DAMAGE_SPLIT";
        if (!damage && ev is not ("PARTY_KILL" or "UNIT_DIED")) return;
        if (f.Count < 9) return;
        string src = f[1], dst = f[5];
        if (!dst.StartsWith("Player-")) return;
        int sf = Flags(f[3]), df = Flags(f[7]);
        var t = Time(m);
        if (damage)
        {
            if (!src.StartsWith("Player-") || src == dst) return;
            var spell = ev.StartsWith("SWING") || f.Count < 11 ? "Melee" : f[10];
            if ((sf & Mine) != 0 && (df & Friendly) == 0)
            {
                // the killing blow is written right AFTER the death: it names the kill, it is not a new hit
                if (st.Dead.TryGetValue(dst, out var d) && t - d < 1)
                {
                    var k = st.Events.FindLastIndex(e => e.Me == src && e.Guid == dst && !e.Death && e.T == d);
                    if (k >= 0 && st.Finishers.Remove(dst)) st.Events[k] = st.Events[k] with { Spell = spell };
                }
                else st.Hits[src + "|" + dst] = (t, spell);
            }
            else if ((df & Mine) != 0 && (sf & Friendly) == 0) st.Hurt[dst] = (t, src, f[2], spell);
            return;
        }
        // death: PARTY_KILL and UNIT_DIED arrive together, one counts
        if (st.Dead.TryGetValue(dst, out var last) && t - last < SameDeath) return;
        if (ev == "UNIT_DIED" && f.Count > 9 && f[9] == "1") return; // Feign Death
        if ((df & Mine) != 0)
        {
            st.Dead[dst] = t;
            if (st.Hurt.TryGetValue(dst, out var h) && t - h.t <= KillerWindow)
                st.Events.Add(new Ev(dst, t, true, h.guid, h.name, st.Zone, h.spell));
            st.Hurt.Remove(dst);
            return;
        }
        if ((df & Friendly) != 0) return;
        st.Dead[dst] = t;
        st.Finishers.Remove(dst);
        if (ev == "PARTY_KILL" && src.StartsWith("Player-") && (sf & Mine) != 0)
        {
            // my killing blow = my hit, even if it was the only one
            st.Finishers.Add(dst);
            st.Hits[src + "|" + dst] = (t, st.Hits.TryGetValue(src + "|" + dst, out var before) ? before.spell : "Melee");
        }
        foreach (var key in st.Hits.Keys.Where(k => k.EndsWith("|" + dst)).ToList())
        {
            var hit = st.Hits[key];
            st.Hits.Remove(key);
            if (t - hit.t <= HitWindow) st.Events.Add(new Ev(key[..key.IndexOf('|')], t, false, dst, f[6], st.Zone, hit.spell));
        }
    }

    static double Time(Match m)
    {
        var local = DateTime.ParseExact(m.Groups[1].Value, "M/d/yyyy H:mm:ss.FFFFFFF", CultureInfo.InvariantCulture);
        var off = m.Groups[2].Success ? TimeSpan.FromHours(double.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture)) : TimeZoneInfo.Local.GetUtcOffset(local);
        return new DateTimeOffset(local, off).ToUnixTimeMilliseconds() / 1000.0;
    }

    static int Flags(string s) => s.StartsWith("0x") && int.TryParse(s.AsSpan(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var v) ? v : 0;

    static List<string> Fields(string s, int start, int max)
    {
        var list = new List<string>(max);
        var sb = new StringBuilder();
        var quoted = false;
        for (var i = start; i < s.Length && list.Count < max; i++)
        {
            if (s[i] == '"') quoted = !quoted;
            else if (s[i] == ',' && !quoted) { list.Add(sb.ToString()); sb.Clear(); }
            else sb.Append(s[i]);
        }
        if (list.Count < max) list.Add(sb.ToString());
        return list;
    }

    /// <summary>"Darkcrow-Felwood-PvP-US" → Darkcrow, Felwood (the end is the realm and the region).</summary>
    static (string nome, string sobrenome) Name(string full)
    {
        var p = Regex.Replace(full, "-[^-]+-[A-Z]{2}$", "").Split('-', 2);
        return (p[0], p.Length > 1 ? p[1] : "");
    }

    // ---------- on top of what the addon saved ----------

    static double Num(Dictionary<string, object?> d, string k) => d.GetValueOrDefault(k) is double v ? v : 0;

    static Dictionary<string, object?> Obj(Dictionary<string, object?> d, string k)
    {
        if (d.GetValueOrDefault(k) is Dictionary<string, object?> o) return o;
        var n = new Dictionary<string, object?>();
        d[k] = n;
        return n;
    }

    static void Add(Dictionary<string, object?> c, Ev e)
    {
        if (c.GetValueOrDefault("feed") is not List<object?> feed) c["feed"] = feed = new List<object?>(); // empty Lua table = {}
        var tags = Obj(c, "tags");
        var tot = Obj(c, "totais");
        var tag = tags.GetValueOrDefault(e.Guid) as Dictionary<string, object?>;
        // class, race and level are not in the log: use what is already known about this enemy
        var known = tag ?? feed.OfType<Dictionary<string, object?>>().LastOrDefault(x => x.GetValueOrDefault("guid") as string == e.Guid);
        var (nome, sobrenome) = Name(e.Name);
        var row = new Dictionary<string, object?>
        {
            ["t"] = Math.Floor(e.T), ["tipo"] = e.Death ? "morte" : "kill", ["guid"] = e.Guid, ["nome"] = nome, ["sobrenome"] = sobrenome,
            ["zona"] = e.Zone, ["habilidade"] = e.Spell, ["aoVivo"] = true,
        };
        foreach (var k in new[] { "classe", "classeEn", "raca", "faccao", "nivel" }) row[k] = known?.GetValueOrDefault(k);
        row["faccao"] ??= c.GetValueOrDefault("faccao") as string == "Horde" ? "Alliance" : "Horde";

        if (e.Death)
        {
            tot["mortes"] = Num(tot, "mortes") + 1;
            c["sequenciaAtual"] = 0.0;
            if (tag != null) tag["mortes"] = Num(tag, "mortes") + 1;
            feed.Add(row);
            return;
        }

        // multi kill: continues the last row if it was a kill less than 2 min ago
        if (feed.LastOrDefault() is Dictionary<string, object?> prev && prev.GetValueOrDefault("tipo") as string != "morte" && e.T - Num(prev, "t") <= MultiWindow)
        {
            var multi = Math.Max(1, Num(prev, "multi")) + 1;
            row["multi"] = multi;
            if (multi > Num(c, "melhorMulti")) c["melhorMulti"] = multi;
        }
        feed.Add(row);
        tot["kills"] = Num(tot, "kills") + 1;
        c["sequenciaAtual"] = Num(c, "sequenciaAtual") + 1;
        tot["melhorSequencia"] = Math.Max(Num(tot, "melhorSequencia"), Num(c, "sequenciaAtual"));
        if (tag == null)
        {
            tags[e.Guid] = tag = new Dictionary<string, object?>
            {
                ["kills"] = 0.0, ["assists"] = 0.0, ["primeira"] = row["t"], ["zona"] = e.Zone, ["raridade"] = "comum", ["aoVivo"] = true,
                ["mortes"] = (double)feed.OfType<Dictionary<string, object?>>().Count(x => x.GetValueOrDefault("guid") as string == e.Guid && x.GetValueOrDefault("tipo") as string == "morte"),
            };
            foreach (var k in new[] { "nome", "sobrenome", "classe", "classeEn", "raca", "faccao", "nivel" }) tag[k] = row[k];
        }
        var kills = Num(tag, "kills") + 1;
        tag["kills"] = kills;
        tag["ultima"] = row["t"];
        // only the kill count is known here; the addon adds the level difference on the next save. Never goes down.
        var rank = kills >= 25 ? 4 : kills >= 10 ? 3 : kills >= 5 ? 2 : kills >= 2 ? 1 : 0;
        if (rank > Array.IndexOf(Ranks, tag.GetValueOrDefault("raridade") as string)) tag["raridade"] = Ranks[rank];
    }

    // ---------- cleanup ----------

    /// <summary>Log files over 7 days old that the ADDON turned on (their start is in LontraxDogTagsDB.logs).
    /// A log the person recorded is never in this list.</summary>
    public static List<string> Old(string? addOnsPath, IEnumerable<double> startedByAddon, DateTime now)
    {
        var list = new List<string>();
        var dir = LogDir(addOnsPath);
        var starts = startedByAddon.Select(s => DateTimeOffset.FromUnixTimeSeconds((long)s).LocalDateTime).ToList();
        if (dir == null || starts.Count == 0) return list;
        if (new DriveInfo(Path.GetPathRoot(dir)!).DriveType != DriveType.Fixed) return list; // no Recycle Bin there
        foreach (var path in Directory.GetFiles(dir, "WoWCombatLog-*.txt"))
        {
            var m = Regex.Match(Path.GetFileName(path), @"^WoWCombatLog-(\d{6}_\d{6})\.txt$");
            if (!m.Success || !DateTime.TryParseExact(m.Groups[1].Value, "MMddyy_HHmmss", CultureInfo.InvariantCulture, DateTimeStyles.None, out var at)) continue;
            if (File.GetLastWriteTime(path) > now.AddDays(-7) || at > now.AddDays(-7)) continue;
            if (starts.Any(s => Math.Abs((s - at).TotalSeconds) <= 5)) list.Add(path);
        }
        return list;
    }

    /// <summary>Sends them to the Recycle Bin (can be restored).</summary>
    public static void Clean(string? addOnsPath, IEnumerable<double> startedByAddon)
    {
        try
        {
            foreach (var path in Old(addOnsPath, startedByAddon, DateTime.Now))
                try
                {
                    Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(path, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs,
                        Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                }
                catch { }
        }
        catch { }
    }
}
