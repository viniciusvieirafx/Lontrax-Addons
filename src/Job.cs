using System.Text;

namespace LontraxAddons;

/// <summary>Profissões tab: reads what the in-game addon LontraxJob saved
/// (WTF\Account\*\SavedVariables\LontraxJob.lua, table LontraxJobDB) and hands it to the page as plain JSON.
/// The format is the contract in "Insta addon\CONTRATO-LontraxJob.md" (unknown fields are ignored by the page).</summary>
static class Job
{
    const string AddonFolder = "LontraxJob";
    const string DbName = "LontraxJobDB";

    /// <summary>"sem" = addon not installed, "ok" = installed.</summary>
    public static string AddonState(string? addOnsPath) =>
        !string.IsNullOrEmpty(addOnsPath) && File.Exists(Path.Combine(addOnsPath, AddonFolder, AddonFolder + ".toc")) ? "ok" : "sem";

    static List<string> Files(string? addOnsPath)
    {
        var list = new List<string>();
        if (string.IsNullOrEmpty(addOnsPath)) return list;
        try
        {
            var flavor = Directory.GetParent(addOnsPath)?.Parent?.FullName;
            var accounts = flavor == null ? null : Path.Combine(flavor, "WTF", "Account");
            if (accounts == null || !Directory.Exists(accounts)) return list;
            foreach (var acc in Directory.GetDirectories(accounts))
            {
                var f = Path.Combine(acc, "SavedVariables", AddonFolder + ".lua");
                if (File.Exists(f)) list.Add(f);
            }
        }
        catch { }
        return list;
    }

    /// <summary>Every character from every WoW account folder (newest save wins) + the zone names the addon learned.</summary>
    public static (List<object?> chars, Dictionary<string, object?> zonas, bool found, DateTime? updated) Read(string? addOnsPath)
    {
        var byKey = new Dictionary<string, Dictionary<string, object?>>();
        var zonas = new Dictionary<string, object?>();
        var found = false;
        DateTime? updated = null;
        foreach (var file in Files(addOnsPath))
        {
            Dictionary<object, object?>? db;
            try { db = Lua.ParseAssignment(File.ReadAllText(file, Encoding.UTF8), DbName); }
            catch { continue; }
            if (db == null) continue;
            // outside the contract, only used for nicer zone names when present
            if (db.GetValueOrDefault("zonas") is Dictionary<object, object?> zs)
                foreach (var (k, v) in zs)
                    if (v is string s) zonas[Key(k)] = s;
            if (db.GetValueOrDefault("personagens") is not Dictionary<object, object?> chars) continue;
            found = true;
            try { var w = File.GetLastWriteTime(file); if (updated == null || w > updated) updated = w; } catch { }
            foreach (var (key, cv) in chars)
            {
                if (cv is not Dictionary<object, object?> raw) continue;
                var c = new Dictionary<string, object?>();
                foreach (var (k, v) in raw)
                    if (Key(k) != "profissoes") c[Key(k)] = v is Dictionary<object, object?> ? null : v;
                c["chave"] = Key(key);
                var profs = new List<object?>();
                if (raw.GetValueOrDefault("profissoes") is Dictionary<object, object?> ps)
                    foreach (var (pk, pv) in ps)
                    {
                        if (pv is not Dictionary<object, object?> p) continue;
                        var o = Flat(p);
                        if (!o.ContainsKey("id") && pk is double d) o["id"] = d;
                        if (p.GetValueOrDefault("proximoTreino") is Dictionary<object, object?> t) o["proximoTreino"] = Flat(t);
                        profs.Add(o);
                    }
                c["profissoes"] = profs;
                var id = Key(key);
                if (byKey.TryGetValue(id, out var old) && Num(old, "atualizado") > Num(c, "atualizado")) continue;
                byKey[id] = c;
            }
        }
        return (byKey.Values.Cast<object?>().ToList(), zonas, found, updated);
    }

    static string Key(object k) => Convert.ToString(k, System.Globalization.CultureInfo.InvariantCulture) ?? "";
    static double Num(Dictionary<string, object?> d, string k) => d.GetValueOrDefault(k) is double v ? v : 0;

    /// <summary>Only plain values (numbers, text, true/false) of a table.</summary>
    static Dictionary<string, object?> Flat(Dictionary<object, object?> t)
    {
        var o = new Dictionary<string, object?>();
        foreach (var (k, v) in t)
            if (v is not Dictionary<object, object?>) o[Key(k)] = v;
        return o;
    }
}
