using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace LontraxAddons;

/// <summary>The rules for everything that comes from outside (catalog, addon zips, the app's own update, names saved
/// by the game). Anything that breaks a rule is refused or left out: other players write part of this text.</summary>
static class Guard
{
    public const string PageOrigin = "https://app.lontrax/";

    // ---------- catalog ----------
    static readonly Regex IdRule = new(@"\A[A-Za-z0-9_-]{1,40}\z");
    static readonly Regex FolderRule = new(@"\A[A-Za-z0-9_!][A-Za-z0-9_!-]{0,63}\z");
    static readonly Regex RepoRule = new(@"\A(?:LontraxWoW|viniciusvieirafx)/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}\z", RegexOptions.IgnoreCase);
    static readonly Regex Device = new(@"\A(?:CON|PRN|AUX|NUL|COM\d|LPT\d)\z", RegexOptions.IgnoreCase);

    /// <summary>Why a catalog entry can't be used (null = fine).</summary>
    public static string? EntryProblem(CatalogEntry e)
    {
        if (!IdRule.IsMatch(e.Id ?? "")) return "id inválido no catálogo";
        if (!RepoRule.IsMatch(e.Repo ?? "") || e.Repo!.Contains("..")) return "o repositório não é da Lontrax";
        foreach (var m in e.Folders())
        {
            var d = m.Destino ?? "";
            if (!FolderRule.IsMatch(d) || Device.IsMatch(d) || d.StartsWith("Blizzard_", StringComparison.OrdinalIgnoreCase))
                return "nome de pasta inválido no catálogo";
            var o = m.Origem ?? "";
            if (o.Contains(':') || o.StartsWith('/') || o.StartsWith('\\') || o.Split('/', '\\').Contains("..")) return "pasta de origem inválida no catálogo";
        }
        return null;
    }

    // ---------- addon zips ----------
    public const long MaxZipBytes = 400_000_000;
    const long MaxUnzippedBytes = 900_000_000;
    const int MaxFiles = 30_000;

    // What a WoW addon is made of. Programs and scripts (.exe .dll .bat .ps1 .vbs .js .lnk .py...) are never copied.
    static readonly HashSet<string> AddonFiles = new(StringComparer.OrdinalIgnoreCase)
    {
        ".lua", ".toc", ".xml", ".tga", ".blp", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ogg", ".mp3", ".wav",
        ".ttf", ".otf", ".txt", ".md", ".json", ".textile",
    };
    static readonly Regex PlainDoc = new(@"\A(?:LICEN[CS]E|COPYING|README|NOTICE|AUTHORS|CHANGELOG)\z", RegexOptions.IgnoreCase);

    public static bool AllowedFile(string name)
    {
        var ext = Path.GetExtension(name);
        return ext.Length == 0 ? PlainDoc.IsMatch(name) : AddonFiles.Contains(ext);
    }

    /// <summary>Unpacks only addon files, always inside <paramref name="dest"/>. Returns how many files were left out.</summary>
    public static int Unzip(string zipFile, string dest)
    {
        var root = Path.GetFullPath(dest) + Path.DirectorySeparatorChar;
        Directory.CreateDirectory(root);
        using var zip = ZipFile.OpenRead(zipFile);
        if (zip.Entries.Count > MaxFiles) throw new GitHubException("O pacote do addon tem arquivos demais. Não instalei.");
        long total = 0;
        var skipped = 0;
        var buf = new byte[81920];
        foreach (var e in zip.Entries)
        {
            var path = e.FullName.Replace('\\', '/');
            if (path.EndsWith('/')) continue;
            var parts = path.Split('/');
            if (parts.Any(p => p.StartsWith(".git"))) continue;
            var full = Path.GetFullPath(Path.Combine(root, path));
            if (path.Contains(':') || parts.Contains("..") || !full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                throw new GitHubException("O pacote do addon tenta gravar fora da pasta dele. Não instalei.");
            if (!AllowedFile(parts[^1])) { skipped++; continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(full)!);
            var program = false;
            using (var src = e.Open())
            using (var dst = File.Create(full))
            {
                int n;
                var first = true;
                while ((n = src.ReadAtLeast(buf, 64, throwOnEndOfStream: false)) > 0)
                {
                    // A Windows program with its name changed still starts with "MZ" and has a zero byte near it.
                    if (first && n >= 64 && buf[0] == 'M' && buf[1] == 'Z' && Array.IndexOf(buf, (byte)0, 0, 64) >= 0) { program = true; break; }
                    first = false;
                    // Counted while unpacking: the size written in the zip can lie.
                    if ((total += n) > MaxUnzippedBytes) throw new GitHubException("O pacote do addon é grande demais. Não instalei.");
                    dst.Write(buf, 0, n);
                }
            }
            if (program) { File.Delete(full); skipped++; }
        }
        return skipped;
    }

    /// <summary>The folder of the repo to copy, never outside the unpacked zip.</summary>
    public static string SourceFolder(string top, string? origem)
    {
        var root = Path.GetFullPath(top);
        if (string.IsNullOrEmpty(origem)) return root;
        var full = Path.GetFullPath(Path.Combine(root, origem.Replace('/', Path.DirectorySeparatorChar)));
        if (!full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new GitHubException("Pasta de origem inválida no catálogo.");
        return full;
    }

    // ---------- the app's own update ----------
    public const long MaxAppBytes = 300_000_000;

    /// <summary>Throws unless the download is exactly the file published on GitHub (size and SHA-256).</summary>
    public static void CheckAppDownload(string file, long size, string? digest)
    {
        using var f = File.OpenRead(file);
        var ok = digest != null && digest.StartsWith("sha256:") && f.Length == size && f.ReadByte() == 'M' && f.ReadByte() == 'Z';
        f.Position = 0;
        if (!ok || !Convert.ToHexString(SHA256.HashData(f)).Equals(digest![7..], StringComparison.OrdinalIgnoreCase))
            throw new GitHubException("O arquivo baixado não é igual ao publicado. Por segurança, não instalei. Tente de novo mais tarde.");
    }

    // ---------- names and texts ----------
    static readonly Regex NameRule = new(@"\A\p{L}+(?:['’ -]\p{L}+)*\z");

    /// <summary>A character name as the game allows: only letters (and ' - or space between them).</summary>
    public static bool IsCharacterName(string? s) => s is { Length: > 0 and <= 60 } && NameRule.IsMatch(s);

    /// <summary>Text that goes into a .lua file of the game: no control characters and no "|" (WoW's color/link/picture codes).</summary>
    public static string LuaText(string? s, int max = 120)
    {
        var sb = new StringBuilder();
        foreach (var ch in s ?? "")
        {
            if (sb.Length >= max) break;
            if (ch == '|') continue;
            sb.Append(char.IsControl(ch) ? ' ' : ch);
        }
        if (sb.Length > 0 && char.IsHighSurrogate(sb[^1])) sb.Length--;
        return sb.Replace("\\", "\\\\").Replace("\"", "\\\"").ToString();
    }

    public static string Short(string? sha) => sha == null ? "" : sha.Length > 7 ? sha[..7] : sha;
}
