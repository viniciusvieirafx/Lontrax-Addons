using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace LontraxAddons;

/// <summary>Per-PC settings: where the AddOns folder is and the GitHub login (encrypted for this Windows user).</summary>
sealed class Settings
{
    public string? AddOnsPath { get; set; }
    public string? TokenProtected { get; set; }
    public string? Login { get; set; }
    public string? AvatarUrl { get; set; }
    /// <summary>Closing the window keeps the app next to the clock, checking for updates.</summary>
    public bool KeepInTray { get; set; } = true;
    public bool StartWithWindows { get; set; } = true;
    /// <summary>Last version (commit) we already told the person about, per addon id.</summary>
    public Dictionary<string, string> Notified { get; set; } = new();

    // ---------- Mercado (auction house) ----------
    /// <summary>Battle.net Client ID + Secret, encrypted for this Windows user.</summary>
    public string? BlizzardKeysProtected { get; set; }
    public int? AhHouse { get; set; }
    public List<int> AhProfessions { get; set; } = new();
    /// <summary>Notify (Windows balloon) when a craft gives at least this much gold profit. 0 = off.</summary>
    public int AhAlertGold { get; set; }
    /// <summary>Character chosen in the Mercado ("nome-sobrenome") and its last known professions.</summary>
    public string? AhCharacter { get; set; }
    public Market.CharInfo? AhCharacterInfo { get; set; }
    /// <summary>Show only recipes the character already knows.</summary>
    public bool AhOnlyKnown { get; set; } = true;
    /// <summary>Recipe ids already announced, with the hour they were announced (no repeat for 6 h).</summary>
    public Dictionary<int, long> AhAlerted { get; set; } = new();
    /// <summary>Lista de desejos: até 10 itens com o preço que a pessoa quer pagar (comprar) ou receber (vender).</summary>
    public List<Market.Vigia> AhVigia { get; set; } = new();

    static string FilePath => Path.Combine(Config.DataDir, "config.json");
    static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public static Settings Load()
    {
        try
        {
            if (File.Exists(FilePath))
                return JsonSerializer.Deserialize<Settings>(File.ReadAllText(FilePath)) ?? new Settings();
        }
        catch { }
        return new Settings();
    }

    public void Save() => File.WriteAllText(FilePath, JsonSerializer.Serialize(this, Json));

    public string? GetToken()
    {
        var env = Environment.GetEnvironmentVariable("LONTRAX_TOKEN");
        if (!string.IsNullOrWhiteSpace(env)) return env.Trim();
        if (string.IsNullOrEmpty(TokenProtected)) return null;
        try
        {
            var raw = ProtectedData.Unprotect(Convert.FromBase64String(TokenProtected), null, DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(raw);
        }
        catch { return null; }
    }

    public void SetToken(string? token)
    {
        TokenProtected = token == null ? null : Convert.ToBase64String(
            ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null, DataProtectionScope.CurrentUser));
        Save();
    }
}
