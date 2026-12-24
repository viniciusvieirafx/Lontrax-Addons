using System.IO.Compression;
using System.Text;
using System.Text.Json;

namespace LontraxAddons;

/// <summary>"--selftest-guard &lt;log&gt; [AddOns folder]": throws hostile input at every door (save files, zips, catalog,
/// app update, names) and checks that good input still passes.</summary>
static class SelfTestGuard
{
    public static int Run(string logPath, string? addOns)
    {
        var log = new StringBuilder();
        var bad = 0;
        void Check(string what, bool ok) { if (!ok) bad++; log.AppendLine((ok ? "ok    " : "FALHOU ") + what); File.WriteAllText(logPath, log.ToString()); }
        bool Throws(Action a) { try { a(); return false; } catch (Exception e) when (e is GitHubException or FormatException) { return true; } }

        // save files: each one must end quickly (finish, or refuse) and never take the app down
        Dictionary<object, object?>? P(string body)
        {
            var t = Task.Run(() => { try { return Lua.ParseAssignment("DB = " + body, "DB"); } catch (FormatException) { return null; } });
            if (!t.Wait(5000)) { log.AppendLine("travou: " + body[..Math.Min(40, body.Length)]); File.WriteAllText(logPath, log.ToString()); Environment.Exit(2); }
            return t.Result;
        }
        foreach (var s in new[] { "{ @@@ }", "{ [ }", "{ ] }", "{ = = }", "{ [\"a\"] = }", "{ foo", "{ \"abc", "{ [\"a\" = 1", "{ function() end }", "{ - }", "{ é }", "{ [ [ [", "{ \"\\999\" }", "{ \"\\", "{", "" }) P(s);
        Check("arquivos quebrados terminam sem travar", true);
        Check("100 mil tabelas aninhadas recusadas", P(string.Concat(Enumerable.Repeat("{", 100_000))) == null);
        var inf = P("{ [\"a\"] = 1e999, [\"b\"] = 1.#INF, [\"c\"] = 5, [\"d\"] = -1.#IND, [\"e\"] = \"x\" }")!;
        Check("infinito vira vazio e o resto fica", inf["a"] == null && inf["b"] == null && inf["d"] == null && inf["c"] is 5.0 && inf["e"] is "x");
        JsonSerializer.Serialize(inf.ToDictionary(k => k.Key.ToString()!, k => k.Value));
        var good = P("{ -- nota\n [\"n\"] = \"a\\\"b\\n\", { 1, 2.5, -3 }, [7] = true, [\"t\"] = { [\"x\"] = nil } , }")!;
        Check("arquivo normal continua igual", good["n"] is "a\"b\n" && good[7.0] is true && good[1.0] is Dictionary<object, object?> { Count: 3 } l && l[3.0] is -3.0);

        // catalog
        CatalogEntry E(string id, string repo, string pasta, string? sub = null) => new() { Id = id, Repo = repo, Pasta = pasta, Subpasta = sub };
        Check("entrada normal passa", Guard.EntryProblem(E("zsbt", "LontraxWoW/ZSBT-amigos", "ZSBT")) == null && Guard.EntryProblem(E("a", "viniciusvieirafx/X", "X", "src/X")) == null);
        foreach (var d in new[] { "..", ".", "", "a/b", "a\\b", "C:", "..\\..\\Startup", "CON", "a.", "Blizzard_UI", "a\n" })
            Check("pasta recusada: " + JsonSerializer.Serialize(d), Guard.EntryProblem(E("x", "LontraxWoW/X", d)) != null);
        foreach (var r in new[] { "outro/X", "LontraxWoW/../outro", "LontraxWoW/..", "LontraxWoW/X?a=1", "LontraxWoW/X/y", "LontraxWoW.evil/X", "" })
            Check("repositório recusado: " + r, Guard.EntryProblem(E("x", r, "X")) != null);
        foreach (var o in new[] { "../x", "a/../../b", "C:\\Windows", "/x", "\\\\pc\\x" })
            Check("origem recusada: " + o, Guard.EntryProblem(E("x", "LontraxWoW/X", "X", o)) != null);
        Check("id recusado", Guard.EntryProblem(E("../x", "LontraxWoW/X", "X")) != null);
        var cat = Environment.GetEnvironmentVariable("LONTRAX_CATALOG");
        if (cat != null)
        {
            var c = JsonSerializer.Deserialize<CatalogFile>(File.ReadAllText(cat), GitHubClient.JsonOptions)!;
            Check($"catálogo de verdade: {c.Addons.Count} addons passam", c.Addons.Count > 0 && c.Addons.All(e => Guard.EntryProblem(e) == null));
        }

        // zips
        var dir = Path.Combine(Path.GetTempPath(), "lontrax-guard-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            string Zip(string name, params (string path, byte[] data)[] files)
            {
                var z = Path.Combine(dir, name + ".zip");
                using var a = ZipFile.Open(z, ZipArchiveMode.Create);
                foreach (var (p, data) in files) { using var s = a.CreateEntry(p).Open(); s.Write(data); }
                return z;
            }
            var txt = Encoding.UTF8.GetBytes("ok");
            var exe = new byte[300]; exe[0] = (byte)'M'; exe[1] = (byte)'Z';
            var outDir = Path.Combine(dir, "a");
            var skipped = Guard.Unzip(Zip("a", ("r/A.lua", txt), ("r/A.toc", txt), ("r/LICENSE", txt), ("r/x.tga", new byte[200_000]), ("r/virus.exe", exe),
                ("r/v.bat", txt), ("r/v.ps1", txt), ("r/v.lnk", txt), ("r/v.dll", exe), ("r/v.scr", exe), ("r/foto.png", exe), ("r/.git/config", txt)), outDir);
            var got = string.Join(" ", Directory.GetFiles(outDir, "*", SearchOption.AllDirectories).Select(Path.GetFileName).Order(StringComparer.Ordinal));
            Check($"só arquivos de addon saem do pacote ({got}; {skipped} fora)", got == "A.lua A.toc LICENSE x.tga" && skipped == 7);
            Check("arquivo grande sai inteiro", new FileInfo(Path.Combine(outDir, "r", "x.tga")).Length == 200_000);
            foreach (var p in new[] { "../fora.lua", "r/../../fora.lua", "C:/fora.lua", "r\\..\\..\\fora.lua" })
                Check("caminho para fora recusado: " + p, Throws(() => Guard.Unzip(Zip("p" + p.GetHashCode(), (p, txt)), Path.Combine(dir, "b"))));
            Check("nada foi gravado fora", !File.Exists(Path.Combine(dir, "fora.lua")));

            // app update
            var f = Path.Combine(dir, "u.exe"); File.WriteAllBytes(f, exe);
            var sha = "sha256:" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(exe)).ToLowerInvariant();
            Check("atualização igual à publicada passa", !Throws(() => Guard.CheckAppDownload(f, 300, sha)));
            Check("atualização sem impressão digital recusada", Throws(() => Guard.CheckAppDownload(f, 300, null)));
            exe[200] = 1; File.WriteAllBytes(f, exe);
            Check("atualização com 1 byte trocado recusada", Throws(() => Guard.CheckAppDownload(f, 300, sha)));
        }
        finally { Directory.Delete(dir, true); }

        // names and texts
        Check("nomes normais passam", new[] { "Miranajanela", "Ação", "Zul'jin", "miranajanela-lontrax", "Kael Ventobravo" }.All(Guard.IsCharacterName));
        Check("nomes estranhos recusados", new[] { "", "<b>", "a/../b", "a?x=1", "|cffff0000X", "a1", "a\n", "http://x", new string('a', 61) }.All(x => !Guard.IsCharacterName(x)));
        Check("texto para o jogo sem códigos", Guard.LuaText("|Hx|h\"\\\n\0]]") == "Hxh\\\"\\\\  ]]");

        if (addOns != null)
        {
            var (fr, ff, _) = new Friends().Read(addOns); var (k, kf, _) = DogTags.Read(addOns); var (j, _, jf, _) = Job.Read(addOns);
            log.AppendLine($"dados de verdade: amigos {ff} {fr.Count} ({fr.Count(x => Guard.IsCharacterName(x.slug))} com nome normal), kills {kf} {k.Count}, profissões {jf} {j.Count}");
        }
        log.AppendLine(bad == 0 ? "GUARD OK" : $"GUARD FALHOU: {bad}");
        File.WriteAllText(logPath, log.ToString());
        return bad == 0 ? 0 : 1;
    }
}
