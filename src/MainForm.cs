using System.Diagnostics;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace LontraxAddons;

sealed class MainForm : Form
{
    WebView2 web = NewWeb();
    static WebView2 NewWeb() => new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(7, 13, 31) };
    readonly Settings settings = Settings.Load();
    readonly GitHubClient gh = new();
    CatalogFile? catalog;
    readonly Dictionary<string, GitHubClient.CommitInfo> latest = new();
    /// <summary>Last commit that changed each addon's banner, cached by the addon's newest commit (asked again only when it changes).</summary>
    readonly Dictionary<string, (string AddonSha, GitHubClient.CommitInfo? Banner)> bannerCommits = new();
    CancellationTokenSource? loginCts;
    bool busy;
    /// <summary>Last cleanup of old combat logs (once a day, when the Kills tab is open).</summary>
    DateTime logsCleaned;

    // ---------- tray: the app keeps running next to the clock and checks for updates ----------
    readonly NotifyIcon tray = new();
    readonly System.Windows.Forms.Timer checkTimer = new() { Interval = 30 * 60 * 1000 };
    readonly bool startHidden;
    bool exiting;
    bool trayHintShown;

    public MainForm(bool startHidden, EventWaitHandle showEvt, EventWaitHandle quitEvt)
    {
        this.startHidden = startHidden;
        // Another copy asked us to show the window (shortcut clicked) or to quit (new version taking over).
        var listener = new Thread(() =>
        {
            while (true)
            {
                var which = WaitHandle.WaitAny(new WaitHandle[] { showEvt, quitEvt });
                try
                {
                    if (which == 0) BeginInvoke(ShowWindow);
                    else { BeginInvoke(() => { exiting = true; Close(); }); return; }
                }
                catch { return; }
            }
        }) { IsBackground = true };
        // HandleCreated fires again when Windows recreates the window (e.g. ShowInTaskbar changes when
        // starting in the tray): start the listener only once.
        HandleCreated += (_, _) => { if (listener.ThreadState.HasFlag(System.Threading.ThreadState.Unstarted)) listener.Start(); };
        Text = "Lontrax — Addons da Aliança";
        BackColor = Color.FromArgb(7, 13, 31);
        MinimumSize = new Size(940, 640);
        Size = new Size(1180, 780);
        StartPosition = FormStartPosition.CenterScreen;
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("ui.brasao.ico"))
            if (s != null) Icon = new Icon(s);
        Controls.Add(web);
        // Pause every animation while the window is not in focus (saves GPU while you play).
        Activated += (_, _) => Post(new { type = "focus", on = true });
        Deactivate += (_, _) => Post(new { type = "focus", on = false });
        Load += async (_, _) => await InitWeb();
        gh.Token = settings.GetToken();

        tray.Icon = Icon;
        tray.Text = "Lontrax Addons";
        tray.Visible = true;
        var menu = new ContextMenuStrip();
        menu.Items.Add("Abrir Lontrax Addons", null, (_, _) => ShowWindow());
        menu.Items.Add("Verificar atualizações agora", null, async (_, _) => await BackgroundCheck(true));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Sair", null, (_, _) => { exiting = true; Close(); });
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_, _) => ShowWindow();
        tray.BalloonTipClicked += (_, _) => ShowWindow();
        checkTimer.Tick += async (_, _) => await BackgroundCheck(false);
        checkTimer.Start();
        market.LoadKeys(settings);
        market.Shared = gh; // no own key: prices come from the Lontrax repo (updated hourly by GitHub)
        marketTimer.Tick += async (_, _) => await MarketTick(manual: false);
        marketTimer.Start();

        if (startHidden)
        {
            // Started with Windows: load quietly, stay in the tray. Never touch ShowInTaskbar here:
            // changing it recreates the window and the page (WebView2) stays blank on the old one.
            Opacity = 0;
            Shown += (_, _) => { Hide(); Opacity = 1; };
        }
        ApplyAutostart();
    }

    // ---------- dark title bar (instead of the default white one) ----------
    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try
        {
            int on = 1;
            // Windows 10 (20H1+) and 11: dark title bar.
            if (DwmSetWindowAttribute(Handle, 20, ref on, sizeof(int)) != 0)
                DwmSetWindowAttribute(Handle, 19, ref on, sizeof(int)); // older Windows 10 builds
            // Windows 11: exact colors (COLORREF = 0x00BBGGRR). Same near-black navy as the app.
            int caption = 0x001F0D07;   // #070D1F
            int text = 0x00D2E3E9;      // #E9E3D2
            int border = 0x00231A0D;    // #0D1A23
            DwmSetWindowAttribute(Handle, 35, ref caption, sizeof(int));
            DwmSetWindowAttribute(Handle, 36, ref text, sizeof(int));
            DwmSetWindowAttribute(Handle, 34, ref border, sizeof(int));
        }
        catch { }
    }

    void ShowWindow()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        SendState();
        SendAddons();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exiting && settings.KeepInTray && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            if (!trayHintShown)
            {
                trayHintShown = true;
                tray.ShowBalloonTip(4000, "Lontrax Addons continua de olho",
                    "Fico aqui perto do relógio e aviso quando sair atualização. Para fechar de vez: botão direito no brasão > Sair.", ToolTipIcon.Info);
            }
            return;
        }
        tray.Visible = false;
        base.OnFormClosing(e);
    }

    void ApplyAutostart()
    {
        if (Environment.GetEnvironmentVariable("LONTRAX_DATA") != null) return; // a test copy never starts with Windows
        try
        {
            using var run = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
            if (run == null) return;
            if (settings.StartWithWindows) run.SetValue("LontraxAddons", $"\"{Environment.ProcessPath}\" --tray");
            else run.DeleteValue("LontraxAddons", false);
        }
        catch { }
    }

    GitHubClient.ReleaseInfo? appUpdate;

    /// <summary>Is there a newer Lontrax Addons? Hidden in the tray: update right away, quietly.
    /// Window open: show the "update the app" bar and let the person click.</summary>
    async Task CheckAppUpdate()
    {
        if (gh.Token == null) return;
        GitHubClient.ReleaseInfo? rel;
        try { rel = await gh.GetLatestAppRelease(Config.CatalogRepo); }
        catch (Exception ex) { LogError("appUpdate", ex); return; }
        if (rel == null || rel.Version <= SelfInstall.CurrentVersion) return;
        appUpdate = rel;
        if (!Visible && !busy) await UpdateApp(quiet: true);
        else Post(new { type = "appUpdate", version = rel.Tag });
    }

    async Task UpdateApp(bool quiet)
    {
        var rel = appUpdate;
        if (rel == null || busy) return;
        busy = true;
        try
        {
            var dir = Path.Combine(Config.DataDir, "tmp");
            Directory.CreateDirectory(dir);
            var file = Path.Combine(dir, "LontraxAddons-" + rel.Tag + ".exe");
            if (!quiet) Post(new { type = "appUpdateProgress", value = 0.02 });
            await gh.DownloadAsset(Config.CatalogRepo, rel.AssetId, file,
                new SyncProgress(p => { if (!quiet) Post(new { type = "appUpdateProgress", value = p }); }));
            Guard.CheckAppDownload(file, rel.Size, rel.Digest);
            if (SelfInstall.FileVersion(file) is not { } v || v < rel.Version)
                throw new GitHubException("O arquivo baixado não é a versão nova. Tente de novo mais tarde.");
            SelfInstall.ApplyUpdate(file, startHidden: !Visible);
            exiting = true;
            Close();
        }
        catch (Exception ex)
        {
            LogError("updateApp", ex);
            if (!quiet) { Toast("erro", "Não deu para atualizar o app: " + ex.Message); Post(new { type = "appUpdate", version = rel.Tag }); }
        }
        finally { busy = false; }
    }

    /// <summary>Checks GitHub for new versions; shows a Windows notification for news not told yet.</summary>
    async Task BackgroundCheck(bool manual)
    {
        if (gh.Token == null || busy) { if (manual) ShowWindow(); return; }
        await CheckAppUpdate();
        if (exiting) return;
        try
        {
            await RefreshCatalog(quiet: !Visible);
            if (catalog == null || settings.AddOnsPath == null) return;
            var news = new List<string>();
            foreach (var e in catalog.Addons)
            {
                if (!latest.TryGetValue(e.Id, out var c)) continue;
                var inst = InstalledInfo.Read(settings.AddOnsPath, e);
                var pending = inst != null ? inst.Sha != c.Sha : e.Obrigatorio;
                if (!pending) continue;
                if (!manual && settings.Notified.TryGetValue(e.Id, out var told) && told == c.Sha) continue;
                settings.Notified[e.Id] = c.Sha;
                news.Add(e.Nome);
            }
            settings.Save();
            if (news.Count > 0)
                tray.ShowBalloonTip(8000, "Atualização para a Lontrax!",
                    (news.Count == 1 ? news[0] + " tem versão nova." : string.Join(", ", news) + " têm versões novas.") + " Clique para atualizar.",
                    ToolTipIcon.Info);
            else if (manual)
                tray.ShowBalloonTip(3000, "Lontrax Addons", "Tudo em dia. Pela Aliança!", ToolTipIcon.Info);
        }
        catch (Exception ex) when (manual)
        {
            tray.ShowBalloonTip(5000, "Lontrax Addons", ex.Message, ToolTipIcon.Warning);
        }
        catch { }
    }

    async Task InitWeb()
    {
        // The page engine (WebView2) can fail to start right after boot or an update (the old copy's
        // engine is still closing: E_ABORT). Never crash: try again a few times with a fresh control.
        var uiDir = ExtractUi();
        for (int attempt = 1; ; attempt++)
        {
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Config.DataDir, "webview"));
                await web.EnsureCoreWebView2Async(env);
                var core = web.CoreWebView2;
                core.Settings.AreDevToolsEnabled = Debugger.IsAttached;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.SetVirtualHostNameToFolderMapping("app.lontrax", uiDir, CoreWebView2HostResourceAccessKind.Allow);
                // Banners are served by the app itself (not a folder mapping): the page engine can be denied
                // reading files in the data folder on some PCs (extra permissions inherited from AppData).
                core.AddWebResourceRequestedFilter("https://banners.lontrax/*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += (_, e) => ServeBanner(core, e);
                // Only the app's own page may give orders to the app, and the window never leaves that page.
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.WebMessageReceived += async (_, e) =>
                {
                    if (e.Source.StartsWith(Guard.PageOrigin, StringComparison.Ordinal)) await OnMessage(e.WebMessageAsJson);
                };
                core.NavigationStarting += (_, e) => { if (!e.Uri.StartsWith(Guard.PageOrigin, StringComparison.Ordinal)) e.Cancel = true; };
                core.FrameNavigationStarting += (_, e) => e.Cancel = true;
                core.DownloadStarting += (_, e) => e.Cancel = true;
                core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
                core.NewWindowRequested += (_, e) => { e.Handled = true; OpenUrl(e.Uri); };
                core.ProcessFailed += (_, e) => { LogError("webview", new Exception("ProcessFailed " + e.ProcessFailedKind)); BeginInvoke(RestartWeb); };
                core.Navigate("https://app.lontrax/index.html");
                return;
            }
            catch (WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show("Falta um componente do Windows (Microsoft Edge WebView2).\n\nQuer abrir a página para instalar? Depois é só abrir o Lontrax Addons de novo.",
                        Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                    OpenUrl("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
                exiting = true;
                Close();
                return;
            }
            catch (Exception ex)
            {
                LogError("webview", ex);
                if (exiting || IsDisposed) return;
                if (attempt >= 6)
                {
                    MessageBox.Show("Não consegui abrir a tela do Lontrax Addons. Feche o app (botão direito no ícone perto do relógio > Sair) e abra de novo.",
                        Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                await Task.Delay(1500 * attempt);
                ReplaceWeb();
            }
        }
    }

    // A failed or crashed engine can't be reused: put a brand-new control in its place.
    void ReplaceWeb()
    {
        var old = web;
        web = NewWeb();
        Controls.Add(web);
        Controls.Remove(old);
        try { old.Dispose(); } catch { }
    }

    bool restarting;
    async void RestartWeb()
    {
        if (restarting || exiting || IsDisposed) return;
        restarting = true;
        try { ReplaceWeb(); await InitWeb(); } finally { restarting = false; }
    }

    static string ExtractUi()
    {
        var dir = Path.Combine(Config.DataDir, "ui");
        Directory.CreateDirectory(dir);
        // Start clean: files from older versions (e.g. the old opening sound) don't stay behind.
        foreach (var old in Directory.GetFiles(dir)) try { File.Delete(old); } catch { }
        var asm = Assembly.GetExecutingAssembly();
        foreach (var name in asm.GetManifestResourceNames().Where(n => n.StartsWith("ui.")))
        {
            using var s = asm.GetManifestResourceStream(name)!;
            using var f = File.Create(Path.Combine(dir, name[3..]));
            s.CopyTo(f);
        }
        return dir;
    }

    // ---------- messages from the page ----------
    async Task OnMessage(string json)
    {
        JsonNode? m;
        try { m = JsonNode.Parse(json); } catch { return; }
        var cmd = (string?)m?["cmd"];
        try
        {
            switch (cmd)
            {
                case "ready":
                    SendState();
                    // Mercado gets ready in the background, so the tab is already filled when clicked.
                    if (market.CanFetch) _ = MarketInit();
                    if (gh.Token != null)
                    {
                        if (startHidden) await BackgroundCheck(false); // started with Windows: just notify
                        else { await RefreshCatalog(); await CheckAppUpdate(); }
                    }
                    break;
                case "login": await Login(); break;
                case "cancelLogin": loginCts?.Cancel(); break;
                case "logout": Logout(); break;
                case "refresh": await RefreshCatalog(); await CheckAppUpdate(); break;
                case "install": await InstallOne((string)m!["id"]!); break;
                case "updateAll": await UpdateAll(); break;
                case "updateApp": await UpdateApp(quiet: false); break;
                case "uninstall": Uninstall((string)m!["id"]!); break;
                case "novidades": await SendNovidades((string)m!["id"]!); break;
                case "pickFolder": PickFolder(); break;
                case "setOption":
                    var opt = (string?)m!["name"];
                    var on = (bool?)m["value"] ?? false;
                    if (opt == "autostart") { settings.StartWithWindows = on; ApplyAutostart(); }
                    if (opt == "tray") settings.KeepInTray = on;
                    settings.Save();
                    SendState();
                    break;
                case "openFolder": if (settings.AddOnsPath != null) Process.Start("explorer.exe", settings.AddOnsPath); break;
                case "openUrl": OpenUrl((string?)m!["url"]); break;
                case "copy": SafeCopy((string?)m!["text"] ?? ""); break;

                // ---------- Amigos ----------
                case "amigos": await SendFriends(refreshApi: true); break;

                // ---------- Kills (Lontrax Dog Tags) ----------
                case "kills":
                    {
                        var path = settings.AddOnsPath;
                        // the log can have many MB: read it outside the window's thread
                        var (chars, found, updated, live) = await Task.Run(() =>
                        {
                            var (c, f, u) = DogTags.Read(path);
                            var l = CombatLog.Apply(path, c);
                            if (logsCleaned.Date != DateTime.Today) { logsCleaned = DateTime.Now; CombatLog.Clean(path, DogTags.LogStarts(path)); }
                            return (c, f, u, l);
                        });
                        Post(new { type = "kills", chars, achou = found, addon = DogTags.AddonState(path), atualizado = updated?.ToString("dd/MM HH:mm"), aoVivo = live?.ToString("dd/MM HH:mm") });
                        break;
                    }

                // ---------- Profissões (LontraxJob) ----------
                case "profs":
                    {
                        var (chars, zonas, found, updated) = Job.Read(settings.AddOnsPath);
                        Post(new { type = "profs", chars, zonas, achou = found, addon = Job.AddonState(settings.AddOnsPath), atualizado = updated?.ToString("dd/MM HH:mm") });
                        break;
                    }

                // ---------- Mercado ----------
                case "ahInit":
                    // English names for the PT | EN toggle (sent as raw JSON, parsed by the page).
                    if (Market.EnglishNamesJson() is string en) Post(new { type = "ahNames", json = en });
                    await MarketInit();
                    break;
                case "ahSaveKeys":
                    market.SaveKeys(settings, (string?)m!["id"], (string?)m["secret"]);
                    try { await market.CheckKeys(); }
                    catch (MarketException) { market.SaveKeys(settings, null, null); SendMarketState(); throw; }
                    Toast("ok", "Chave da Blizzard salva! Agora os preços vêm direto da Blizzard.");
                    await MarketInit();
                    break;
                case "ahForgetKeys":
                    market.SaveKeys(settings, null, null);
                    Toast("ok", "Pronto: usando os preços da galera.");
                    await MarketTick(manual: false);
                    SendMarketState(); SendMarketRows();
                    break;
                case "ahSetHouse":
                    settings.AhHouse = (int?)m!["id"];
                    settings.Save();
                    await MarketTick(manual: true);
                    break;
                case "ahSetProfs":
                    settings.AhProfessions = m!["ids"]!.AsArray().Select(x => (int)x!).ToList();
                    settings.Save();
                    SendMarketRows();
                    break;
                case "ahSetAlert":
                    settings.AhAlertGold = Math.Max(0, (int?)m!["gold"] ?? 0);
                    settings.Save();
                    break;
                case "ahRefresh": await MarketTick(manual: true); break;
                case "ahChars":
                    var list = await market.GuildCharacters();
                    Post(new { type = "ahChars", lista = list.Select(x => new { slug = x.slug, nome = x.nome }) });
                    break;
                case "ahSetChar":
                    {
                        var text = ((string?)m!["nome"] ?? "").Trim();
                        if (text.Length == 0) { settings.AhCharacter = null; settings.AhCharacterInfo = null; settings.Save(); SendMarketState(); break; }
                        var slug = text.Contains(' ') || !text.Contains('-') ? Market.Slug(text) : text.ToLowerInvariant();
                        var info = await market.LoadCharacter(slug);
                        if (info == null)
                        {
                            var why = market.UsingShared ? market.WhyMissing(slug) : null;
                            Toast("erro", why?.motivo switch
                            {
                                "sem-profissao" => $"Achei {why.nome}, mas a Blizzard ainda não mostra nenhuma profissão dele. Aprenda uma profissão e saia do jogo com o personagem; a lista da galera atualiza em até 1 hora.",
                                "nao-achado" => $"A Blizzard ainda não mostra a ficha de {why.nome}. O personagem precisa ser nível 10+ e sair do jogo uma vez; a lista da galera atualiza em até 1 hora.",
                                _ when market.UsingShared => $"Não achei \"{text}\" na lista da galera. Escreva nome e sobrenome como no jogo. Só aparecem personagens que estão na lista de amigos do Lontrax no jogo e que têm profissão.",
                                _ => $"Não achei \"{text}\". Escreva nome e sobrenome como no jogo; o personagem precisa ser nível 10+ e ter deslogado uma vez.",
                            });
                            break;
                        }
                        settings.AhCharacter = slug;
                        settings.AhCharacterInfo = info;
                        // First time: mark this character's professions so the table already makes sense.
                        if (settings.AhProfessions.Count == 0 && market.Book != null)
                            settings.AhProfessions = market.Book.Professions.Where(p => info.profissoes.ContainsKey(p.Id.ToString())).Select(p => p.Id).ToList();
                        settings.Save();
                        Toast("ok", $"{info.nome}: profissões carregadas!");
                        SendMarketState(); SendMarketRows();
                        break;
                    }
                case "ahBags":
                    {
                        ImportGameScan();
                        var files = Bags.Files(settings.AddOnsPath);
                        var chars = Bags.Read(settings.AddOnsPath);
                        if (settings.AhHouse is not int bh || market.GetSnapshot(bh) == null)
                        {
                            Post(new { type = "ahBags", achou = files.Count > 0, semPrecos = true, personagens = Array.Empty<object>() });
                            break;
                        }
                        var ci = settings.AhCharacterInfo;
                        Post(new
                        {
                            type = "ahBags",
                            achou = files.Count > 0,
                            personagens = chars.Select(c =>
                            {
                                // Known recipes only count for the same character chosen in the Mercado.
                                var same = ci != null && ci.nome.StartsWith(c.nome, StringComparison.OrdinalIgnoreCase);
                                var known = same ? ci!.profissoes.Values.SelectMany(p => p.receitas).ToHashSet() : null;
                                return new
                                {
                                    c.guid, c.nome, c.nivel, c.dinheiro,
                                    atualizado = c.atualizado?.ToString("dd/MM HH:mm"),
                                    bancoAtualizado = c.bancoAtualizado?.ToString("dd/MM HH:mm"),
                                    bolsas = Bags.Advise(market, bh, c.bolsas, known),
                                    banco = Bags.Advise(market, bh, c.banco, known),
                                };
                            }),
                        });
                        break;
                    }
                case "ahSetOnlyKnown":
                    settings.AhOnlyKnown = (bool?)m!["on"] ?? false;
                    settings.Save();
                    break;
                case "ahRecipes":
                    await RunMarket("receitas", () => market.LoadRecipes(MarketProgress("receitas"), force: true));
                    SendMarketState(); SendMarketRows();
                    break;
                case "ahCompare":
                    var fac = (string?)m!["faction"] ?? "Aliança";
                    List<object>? cmp = null;
                    await RunMarket("comparar", async () => cmp = await market.CompareHouses(fac, MarketProgress("comparar")));
                    if (cmp != null) Post(new { type = "ahCompare", faction = fac, casas = cmp });
                    break;
                case "ahVigia":
                    SendVigia(withNames: true);
                    break;
                case "ahVigiaSet":
                    {
                        var old = settings.AhVigia.ToDictionary(v => (v.item, v.tipo), v => v);
                        var nova = new List<Market.Vigia>();
                        foreach (var x in m!["lista"]!.AsArray())
                        {
                            var v = new Market.Vigia
                            {
                                item = (int)x!["item"]!,
                                nome = ((string?)x["nome"] ?? "").Trim(),
                                tipo = (string?)x["tipo"] == "vender" ? "vender" : "comprar",
                                preco = Math.Max(1, (long?)x["preco"] ?? 1),
                            };
                            if (v.item <= 0 || nova.Any(o => o.item == v.item && o.tipo == v.tipo)) continue;
                            // Already at the price when chosen: no Windows warning for that (the list already shows it).
                            var snapNow = settings.AhHouse is int vh ? market.GetSnapshot(vh) : null;
                            Price? pv = null;
                            snapNow?.Prices.TryGetValue(v.item, out pv);
                            v.avisado = old.TryGetValue((v.item, v.tipo), out var o2) && o2.preco == v.preco ? o2.avisado : Market.VigiaBateu(v, pv);
                            nova.Add(v);
                            if (nova.Count >= Market.VigiaMax) break;
                        }
                        settings.AhVigia = nova;
                        settings.Save();
                        SendPricesToGame(force: true);
                        SendVigia(withNames: false);
                        SendMarketState();
                        break;
                    }
                case "ahHistory":
                    if (settings.AhHouse is int hh)
                        Post(new { type = "ahHistory", item = (int)m!["item"]!, pontos = market.ItemHistory(hh, (int)m["item"]!), inicio = market.HistoryStart(hh) });
                    break;
            }
        }
        catch (Exception ex)
        {
            LogError(cmd ?? "?", ex);
            Toast("erro", ex is GitHubException or MarketException ? ex.Message : "Algo deu errado: " + ex.Message);
            if (ex is GitHubException { Status: System.Net.HttpStatusCode.Unauthorized }) Logout();
        }
    }

    /// <summary>Sends a message to the page. Safe from any thread (the Mercado download reports progress
    /// from worker threads; WebView2 only accepts calls on the window's thread).</summary>
    void Post(object payload)
    {
        var json = JsonSerializer.Serialize(payload);
        if (InvokeRequired)
        {
            try { BeginInvoke(() => web.CoreWebView2?.PostWebMessageAsJson(json)); } catch { }
            return;
        }
        web.CoreWebView2?.PostWebMessageAsJson(json);
    }
    void Toast(string kind, string text) => Post(new { type = "toast", kind, text });

    void SendState()
    {
        if (settings.AddOnsPath == null || !Directory.Exists(settings.AddOnsPath))
        {
            settings.AddOnsPath = WowLocator.Find();
            settings.Save();
        }
        Post(new
        {
            type = "state",
            loggedIn = gh.Token != null,
            login = settings.Login,
            avatar = settings.AvatarUrl,
            addonsPath = settings.AddOnsPath,
            wowRunning = WowLocator.WowIsRunning(),
            configured = !Config.GitHubClientId.StartsWith("COLOQUE") || Environment.GetEnvironmentVariable("LONTRAX_TOKEN") != null,
            version = Application.ProductVersion.Split('+')[0],
            autostart = settings.StartWithWindows,
            keepInTray = settings.KeepInTray,
        });
    }

    // ---------- login ----------
    /// <summary>The clipboard can be busy (another program holding it): retry, and never let it break the login.</summary>
    static void SafeCopy(string text)
    {
        try { Clipboard.SetDataObject(text, true, 10, 100); } catch (Exception ex) { LogError("clipboard", ex); }
    }

    internal static void LogError(string where, Exception ex)
    {
        try
        {
            var file = Path.Combine(Config.DataDir, "erros.log");
            // Offline, the market and update checks log a line every 15 minutes: keep only the newest ~100 KB.
            if (File.Exists(file) && new FileInfo(file).Length > 200_000)
            {
                var lines = File.ReadAllLines(file);
                File.WriteAllLines(file, lines[(lines.Length / 2)..]);
            }
            File.AppendAllText(file,
                $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{where}] {ex.GetType().Name}: {ex.Message}{Environment.NewLine}");
        }
        catch { }
    }

    async Task Login()
    {
        loginCts?.Cancel();
        loginCts = new CancellationTokenSource();
        string token;
        try
        {
            var dc = await GitHubClient.StartDeviceLogin();
            Post(new { type = "deviceCode", code = dc.UserCode, uri = dc.VerificationUri });
            SafeCopy(dc.UserCode);
            token = await GitHubClient.WaitDeviceLogin(dc, loginCts.Token);
        }
        catch (TaskCanceledException) { Post(new { type = "loginCancelled" }); return; }
        catch (Exception ex)
        {
            LogError("login", ex);
            Post(new { type = "loginCancelled" });
            Toast("erro", ex is GitHubException ? ex.Message : "Não deu para entrar: " + ex.Message);
            return;
        }
        gh.Token = token;
        settings.SetToken(token);
        try
        {
            var (login, avatar) = await gh.GetUser();
            settings.Login = login;
            settings.AvatarUrl = avatar;
            settings.Save();
        }
        catch (Exception ex) { LogError("user", ex); }
        Toast("ok", $"Bem-vindo, {settings.Login ?? "herói"}! Pela Aliança!");
        SendState();
        await RefreshCatalog();
        await CheckAppUpdate();
    }

    void Logout()
    {
        gh.Token = null;
        settings.Login = null;
        settings.AvatarUrl = null;
        settings.SetToken(null);
        catalog = null;
        SendState();
    }

    // ---------- catalog ----------
    async Task RefreshCatalog(bool quiet = false)
    {
        if (gh.Token == null || busy) return;
        if (!quiet) Post(new { type = "loading" });
        // LONTRAX_CATALOG: tests read a local catalogo.json instead of the real one.
        var localCatalog = Environment.GetEnvironmentVariable("LONTRAX_CATALOG");
        var raw = localCatalog != null ? File.ReadAllText(localCatalog)
            : await gh.GetRawFile(Config.CatalogRepo, Config.CatalogFile, Config.CatalogRef);
        catalog = JsonSerializer.Deserialize<CatalogFile>(raw, GitHubClient.JsonOptions) ?? new CatalogFile();
        // Entries that break the rules (folder outside AddOns, repo that is not ours...) don't even show up.
        catalog.Addons.RemoveAll(e =>
        {
            var bad = Guard.EntryProblem(e);
            if (bad != null) LogError("catalogo", new Exception($"{e.Id}: {bad}"));
            return bad != null;
        });
        latest.Clear();
        var errors = new Dictionary<string, string>();
        await Task.WhenAll(catalog.Addons.Select(async e =>
        {
            try { var c = await gh.GetLatestCommit(e.Repo, e.Ref); lock (latest) latest[e.Id] = c; }
            catch (GitHubException ex) { lock (errors) errors[e.Id] = ex.Message; }
        }));
        SendAddons(errors);
        // Banners come after the list (the cards show right away, the pictures pop in).
        var gotBanners = await FetchBanners();
        if (await FetchBannerDates() | gotBanners) SendAddons(errors);
    }

    // ---------- addon banners ----------
    static string BannerDir => Path.Combine(Config.DataDir, "banners");

    /// <summary>Cached file name of an addon's banner: changes with each new version of the addon.</summary>
    string? BannerFile(CatalogEntry e)
    {
        if (string.IsNullOrWhiteSpace(e.Banner) || !latest.TryGetValue(e.Id, out var c)) return null;
        var ext = Path.GetExtension(e.Banner).ToLowerInvariant();
        if (ext is not (".png" or ".jpg" or ".jpeg" or ".webp" or ".gif")) return null;
        var safeId = string.Concat(e.Id.Where(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_'));
        return $"{safeId}-{Guard.Short(c.Sha)}{ext}";
    }

    void ServeBanner(CoreWebView2 core, CoreWebView2WebResourceRequestedEventArgs e)
    {
        try
        {
            var name = Path.GetFileName(Uri.UnescapeDataString(new Uri(e.Request.Uri).AbsolutePath));
            var file = Path.Combine(BannerDir, name);
            if (name.Length == 0 || !File.Exists(file)) { e.Response = core.Environment.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
            var type = Path.GetExtension(name).ToLowerInvariant() switch
            {
                ".png" => "image/png", ".webp" => "image/webp", ".gif" => "image/gif", _ => "image/jpeg",
            };
            var stream = new MemoryStream(File.ReadAllBytes(file));
            e.Response = core.Environment.CreateWebResourceResponse(stream, 200, "OK", $"Content-Type: {type}\r\nCache-Control: max-age=86400");
        }
        catch (Exception ex) { LogError("banner", ex); }
    }

    async Task<bool> FetchBanners()
    {
        if (catalog == null) return false;
        var got = false;
        foreach (var e in catalog.Addons)
        {
            var name = BannerFile(e);
            if (name == null) continue;
            var file = Path.Combine(BannerDir, name);
            if (File.Exists(file)) continue;
            try
            {
                var bytes = await gh.GetRawBytes(e.Repo, e.Banner!, latest[e.Id].Sha);
                if (bytes.Length == 0 || bytes.Length > 8_000_000) continue;
                Directory.CreateDirectory(BannerDir);
                File.WriteAllBytes(file, bytes);
                // Old versions of this addon's banner are not needed anymore.
                var prefix = name[..(name.Length - 7 - Path.GetExtension(name).Length)]; // "id-"
                foreach (var old in Directory.GetFiles(BannerDir))
                {
                    var n = Path.GetFileNameWithoutExtension(old);
                    if (n.Length == prefix.Length + 7 && n.StartsWith(prefix) && Path.GetFileName(old) != name)
                        try { File.Delete(old); } catch { }
                }
                got = true;
            }
            catch (Exception ex) { LogError("banner", ex); }
        }
        return got;
    }

    /// <summary>When each banner last changed (for the "Banners novos!" announcement).</summary>
    async Task<bool> FetchBannerDates()
    {
        if (catalog == null) return false;
        var changed = false;
        await Task.WhenAll(catalog.Addons.Select(async e =>
        {
            if (string.IsNullOrWhiteSpace(e.Banner)) return;
            GitHubClient.CommitInfo? c;
            lock (latest) if (!latest.TryGetValue(e.Id, out c)) return;
            lock (bannerCommits) if (bannerCommits.TryGetValue(e.Id, out var old) && old.AddonSha == c.Sha) return;
            try
            {
                var b = await gh.GetLastCommitOfPath(e.Repo, e.Banner!, c.Sha);
                lock (bannerCommits) bannerCommits[e.Id] = (c.Sha, b);
                changed = true;
            }
            catch (Exception ex) { LogError("bannerDate", ex); }
        }));
        return changed;
    }

    void SendAddons(Dictionary<string, string>? errors = null)
    {
        if (catalog == null) return;
        var path = settings.AddOnsPath;
        var items = catalog.Addons.Select(e =>
        {
            latest.TryGetValue(e.Id, out var c);
            GitHubClient.CommitInfo? bc = null;
            lock (bannerCommits) if (bannerCommits.TryGetValue(e.Id, out var bk)) bc = bk.Banner;
            var inst = path != null ? InstalledInfo.Read(path, e) : null;
            var exists = path != null && InstalledInfo.FolderExists(path, e);
            string status;
            string? err = null;
            if (errors != null && errors.TryGetValue(e.Id, out var x)) { status = "erro"; err = x; }
            else if (!exists) status = "nao_instalado";
            else if (inst == null) status = "externo";
            else if (c != null && inst.Sha == c.Sha) status = "atualizado";
            else status = "atualizar";
            return new
            {
                id = e.Id, nome = e.Nome, descricao = e.Descricao, autor = e.Autor, tags = e.Tags ?? new List<string>(),
                repo = e.Repo, status, erro = err, obrigatorio = e.Obrigatorio,
                lancado = e.Lancado, temBanner = !string.IsNullOrWhiteSpace(e.Banner),
                bannerData = bc?.Date.ToLocalTime().ToString("yyyy-MM-dd"), bannerVer = Guard.Short(bc?.Sha),
                banner = BannerFile(e) is string bf && File.Exists(Path.Combine(BannerDir, bf)) ? "https://banners.lontrax/" + bf : null,
                instalado = inst == null ? null : new { sha = Guard.Short(inst.Sha), data = inst.Instalado.ToString("dd/MM/yyyy HH:mm") },
                novo = c == null ? null : new { sha = Guard.Short(c.Sha), data = c.Date.ToLocalTime().ToString("dd/MM/yyyy HH:mm"), msg = c.Message },
            };
        }).ToList();
        Post(new { type = "addons", titulo = catalog.Titulo, mensagem = catalog.Mensagem, items, wowRunning = WowLocator.WowIsRunning() });
    }

    // ---------- install ----------
    bool CheckPath()
    {
        if (settings.AddOnsPath != null && Directory.Exists(settings.AddOnsPath)) return true;
        Toast("erro", "Não achei a pasta do WoW. Clique em \"Alterar\" e escolha a pasta AddOns.");
        return false;
    }

    /// <summary>"Novidades" of an addon: its NOVIDADES.md (written for the friends, in Portuguese) or, when the
    /// repo has none, its last commits. Commits after the installed one are marked new.</summary>
    async Task SendNovidades(string id)
    {
        var e = catalog?.Addons.FirstOrDefault(a => a.Id == id);
        if (e == null) return;
        var path = settings.AddOnsPath;
        var inst = path != null ? InstalledInfo.Read(path, e) : null;
        var instalado = inst?.Instalado.ToString("yyyy-MM-dd");
        try
        {
            string? md = null;
            try { md = await gh.GetRawFile(e.Repo, "NOVIDADES.md", e.Ref); }
            catch (GitHubException ex) when (ex.Status == System.Net.HttpStatusCode.NotFound) { }
            object? commits = null;
            if (md == null)
            {
                var list = await gh.GetCommits(e.Repo, e.Ref, 15);
                var novo = inst != null; // everything before the installed commit is new (all 15 if it is older)
                var lista = new List<object>();
                foreach (var c in list)
                {
                    if (inst != null && c.Sha == inst.Sha) novo = false;
                    lista.Add(new { msg = c.Message, data = c.Date.ToLocalTime().ToString("dd/MM/yyyy"), novo });
                }
                commits = lista;
            }
            Post(new { type = "novidades", id, nome = e.Nome, md, commits, instalado });
        }
        catch (Exception ex)
        {
            Post(new { type = "novidades", id, nome = e.Nome, erro = ex.Message });
        }
    }

    async Task InstallOne(string id, bool refresh = true)
    {
        if (busy || catalog == null || !CheckPath()) return;
        var e = catalog.Addons.FirstOrDefault(a => a.Id == id);
        if (e == null) return;
        busy = true;
        try
        {
            if (!latest.TryGetValue(id, out var c)) { c = await gh.GetLatestCommit(e.Repo, e.Ref); latest[id] = c; }
            Post(new { type = "progress", id, value = 0.02 });
            await Installer.Install(gh, settings.AddOnsPath!, e, c, new SyncProgress(p => Post(new { type = "progress", id, value = p })));
            if (e.Folders().Any(f => f.Destino == GamePrices.AddonFolder)) { SendPricesToGame(force: true); SendMarketState(); }
            Toast("ok", $"{e.Nome} instalado!" + (WowLocator.WowIsRunning() ? " No jogo, digite /reload." : ""));
        }
        catch (Exception ex)
        {
            Toast("erro", $"{e.Nome}: " + (ex is GitHubException ? ex.Message : ex.Message));
        }
        finally
        {
            busy = false;
            Post(new { type = "progressEnd", id });
            if (refresh) SendAddons();
        }
    }

    async Task UpdateAll()
    {
        if (catalog == null || !CheckPath()) return;
        var path = settings.AddOnsPath!;
        var todo = catalog.Addons.Where(e =>
        {
            if (!latest.TryGetValue(e.Id, out var c)) return false;
            var inst = InstalledInfo.Read(path, e);
            // Only what the person already has from the app; a missing or outside copy only when it's mandatory.
            return inst != null ? inst.Sha != c.Sha : e.Obrigatorio;
        }).ToList();
        if (todo.Count == 0) { Toast("ok", "Tudo em dia. Nada para atualizar!"); return; }
        foreach (var e in todo) await InstallOne(e.Id, refresh: false);
        SendAddons();
    }

    void Uninstall(string id)
    {
        if (catalog == null || !CheckPath()) return;
        var e = catalog.Addons.FirstOrDefault(a => a.Id == id);
        if (e == null) return;
        Installer.Uninstall(settings.AddOnsPath!, e);
        Toast("ok", $"{e.Nome} removido (uma cópia ficou guardada nos backups).");
        SendAddons();
    }

    void PickFolder()
    {
        using var dlg = new FolderBrowserDialog
        {
            Description = "Escolha a pasta AddOns do WoW (World of Warcraft\\_forever_\\Interface\\AddOns)",
            UseDescriptionForTitle = true,
            InitialDirectory = settings.AddOnsPath ?? "",
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        var p = dlg.SelectedPath;
        // Accept the WoW folder or _forever_ too, and walk down to AddOns.
        foreach (var guess in new[] { p, Path.Combine(p, "AddOns"), Path.Combine(p, "Interface", "AddOns"), Path.Combine(p, Config.WowFlavor, "Interface", "AddOns") })
        {
            if (WowLocator.LooksLikeAddOns(guess)) { p = guess; break; }
        }
        if (!WowLocator.LooksLikeAddOns(p))
        {
            Toast("erro", "Essa não parece ser a pasta AddOns do WoW.");
            return;
        }
        settings.AddOnsPath = p;
        settings.Save();
        SendState();
        SendAddons();
    }

    // ---------- Mercado: auction house prices and craft profit ----------
    readonly Market market = new();
    readonly Friends friends = new();

    /// <summary>Friends tab: what Lontrax Amigos saved in the game, plus API extras with an own key.</summary>
    async Task SendFriends(bool refreshApi)
    {
        try
        {
            var (list, found, updated) = friends.Read(settings.AddOnsPath);
            Post(new
            {
                type = "amigos",
                lista = list,
                achou = found,
                addon = Friends.AddonState(settings.AddOnsPath),
                atualizado = updated?.ToString("dd/MM HH:mm"),
                maxNivel = Friends.MaxLevel,
                chave = market.Api.HasKeys,
            });
            if (refreshApi && list.Count > 0 && await friends.RefreshApi(market.Api, list.Select(f => f.slug)))
                await SendFriends(refreshApi: false);
            if (found) await SendFriendsList(list);
        }
        catch (Exception ex) { LogError("amigos", ex); }
    }

    /// <summary>Owner only (has the Blizzard key): keeps the Mercado's shared character list = the in-game friends list.</summary>
    async Task SendFriendsList(List<Friends.Friend>? list = null)
    {
        if (!market.Api.HasKeys) return;
        try
        {
            if (list == null)
            {
                var (l, found, _) = friends.Read(settings.AddOnsPath);
                if (!found) return;
                list = l;
            }
            await FriendsList.Sync(list);
        }
        catch (Exception ex) { LogError("amigosLista", ex); }
    }
    readonly System.Windows.Forms.Timer marketTimer = new() { Interval = 15 * 60 * 1000 };
    bool marketBusy;

    IProgress<double> MarketProgress(string what) => new SyncProgress(p => Post(new { type = "ahProgress", what, value = p }));

    /// <summary>Runs one market job at a time and turns its errors into a message on screen.</summary>
    async Task<bool> RunMarket(string what, Func<Task> job)
    {
        if (marketBusy) return false;
        marketBusy = true;
        Post(new { type = "ahProgress", what, value = 0.01 });
        try { await job(); return true; }
        catch (MarketException ex)
        {
            LogError("market", ex);
            Post(new { type = "ahError", text = ex.Message, badKeys = ex.BadKeys });
            return false;
        }
        catch (Exception ex)
        {
            LogError("market", ex);
            Post(new { type = "ahError", text = "Algo deu errado no Mercado: " + ex.Message });
            return false;
        }
        finally { marketBusy = false; Post(new { type = "ahProgressEnd", what }); }
    }

    void SendMarketState()
    {
        var snap = settings.AhHouse is int h ? market.GetSnapshot(h) : null;
        Post(new
        {
            type = "ahState",
            hasKeys = market.CanFetch,
            chavePropria = market.Api.HasKeys,
            casas = market.Houses.Select(x => new { id = x.Id, nome = x.Name, faccao = x.Faction }),
            casa = settings.AhHouse,
            profissoes = market.Book?.Professions.Select(p => new { id = p.Id, nome = p.Name, receitas = p.Recipes.Count }),
            escolhidas = settings.AhProfessions,
            alerta = settings.AhAlertGold,
            atualizado = snap?.LastModified.ToLocalTime().ToString("dd/MM HH:mm"),
            checado = snap?.Fetched.ToLocalTime().ToString("HH:mm"),
            taxa = Market.AhCut,
            soConhecidas = settings.AhOnlyKnown,
            jogo = GameState(),
            doJogo = snap?.Origem == "jogo",
            personagem = settings.AhCharacterInfo is not { } ci ? null : new
            {
                ci.slug,
                ci.nome,
                lido = ci.lido.ToLocalTime().ToString("dd/MM HH:mm"),
                profissoes = ci.profissoes.Select(kv => new
                {
                    id = int.Parse(kv.Key),
                    nome = market.Book?.Professions.FirstOrDefault(p => p.Id.ToString() == kv.Key)?.Name ?? kv.Key,
                    kv.Value.nivel,
                    kv.Value.max,
                }),
                conhecidas = ci.profissoes.Values.SelectMany(p => p.receitas).Distinct(),
            },
        });
    }

    /// <summary>Writes the AH prices into AddOns\LontraxMercado\Precos.lua (in-game tooltips) when they are newer
    /// than what is there, the house changed or <paramref name="force"/>. True when the file was written.</summary>
    bool SendPricesToGame(bool force = false)
    {
        try
        {
            if (settings.AhHouse is not int h || market.GetSnapshot(h) is not { } snap) return false;
            var cur = GamePrices.ReadHeader(settings.AddOnsPath);
            if (!force && cur != null && cur.House == h && cur.PricesFrom >= snap.LastModified) return false;
            return GamePrices.Write(settings.AddOnsPath, snap, HouseLabel(h), settings.AhVigia);
        }
        catch (Exception ex) { LogError("precos-jogo", ex); return false; }
    }

    /// <summary>The in-game "Escanear tudo" result (saved by the game on /reload or logout) becomes the prices of the
    /// chosen house when it is newer. True when it was used.</summary>
    bool ImportGameScan()
    {
        try
        {
            if (settings.AhHouse is not int h || Bags.ReadScan(settings.AddOnsPath) is not { } scan) return false;
            if (!market.ApplyGameScan(h, scan.When, scan.Prices)) return false;
            VigiaAlert(h);
            SendPricesToGame();
            SendMarketState();
            SendMarketRows();
            Post(new { type = "ahInfo", text = $"Usei o seu escaneamento do jogo ({scan.When.ToLocalTime():dd/MM HH:mm}, {scan.Prices.Count} itens) para os preços." });
            return true;
        }
        catch (Exception ex) { LogError("escaneamento", ex); return false; }
    }

    /// <summary>Same name the Mercado shows: "Aliança 1 (casa 110)".</summary>
    string HouseLabel(int house)
    {
        var x = market.Houses.FirstOrDefault(c => c.Id == house);
        if (x == null) return $"casa {house}";
        var i = market.Houses.Where(c => c.Faction == x.Faction).ToList().IndexOf(x);
        return $"{x.Faction} {i + 1} (casa {house})";
    }

    object GameState()
    {
        var installed = GamePrices.AddonInstalled(settings.AddOnsPath);
        var w = installed ? GamePrices.ReadHeader(settings.AddOnsPath) : null;
        return new
        {
            instalado = installed,
            enviado = w?.WrittenAt.ToString("dd/MM HH:mm"),
            precosDe = w?.PricesFrom.ToLocalTime().ToString("dd/MM HH:mm"),
            mesmaCasa = w != null && settings.AhHouse == w.House,
            jogoAberto = WowLocator.WowIsRunning(),
        };
    }

    void SendMarketRows()
    {
        if (settings.AhHouse is not int h || market.Book == null) return;
        Post(new { type = "ahRows", rows = market.Compute(h, settings.AhProfessions), itens = market.SearchItems(h, BagNames()) });
    }

    async Task MarketInit()
    {
        if (!market.CanFetch) { SendMarketState(); return; }
        await RunMarket("receitas", async () =>
        {
            await market.LoadHouses();
            await market.LoadRecipes(MarketProgress("receitas"));
        });
        SendMarketState();
        SendMarketRows();
        ImportGameScan();
        if (settings.AhHouse is int h && (market.GetSnapshot(h) is not { } s || DateTime.UtcNow - s.Fetched > TimeSpan.FromMinutes(20)))
            await MarketTick(manual: false);
        else if (SendPricesToGame()) SendMarketState();
        if (market.RecipesStale) await RefreshRecipesQuietly();
        await SendFriendsList();
    }

    bool recipesRefreshing;

    /// <summary>Weekly: downloads the recipes again in the background while the old list stays on screen.</summary>
    async Task RefreshRecipesQuietly()
    {
        if (recipesRefreshing || !market.Api.HasKeys) return;
        recipesRefreshing = true;
        try
        {
            await market.LoadRecipes(null, force: true);
            SendMarketState();
            SendMarketRows();
        }
        catch (Exception ex) { LogError("recipes", ex); }
        finally { recipesRefreshing = false; }
    }

    /// <summary>Every 15 minutes: asks Blizzard whether the house has a newer dump (cheap when nothing changed).</summary>
    async Task MarketTick(bool manual)
    {
        if (!market.CanFetch || settings.AhHouse is not int h) { if (manual) SendMarketState(); return; }
        ImportGameScan();
        var fresh = false;
        var ok = await RunMarket("precos", async () =>
        {
            if (market.Book == null) { await market.LoadHouses(); await market.LoadRecipes(MarketProgress("receitas")); }
            fresh = await market.Refresh(h);
            await market.MergeSharedHistory(h);
        });
        if (!ok) return;
        SendPricesToGame();
        // Character sheet changes only after logout: re-read it now and then, quietly.
        if (settings.AhCharacter is string cs && (settings.AhCharacterInfo == null || manual || DateTime.UtcNow - settings.AhCharacterInfo.lido > TimeSpan.FromMinutes(50)))
        {
            try { if (await market.LoadCharacter(cs) is { } ci) { settings.AhCharacterInfo = ci; settings.Save(); } }
            catch (Exception ex) { LogError("character", ex); }
        }
        SendMarketState();
        if (fresh || manual) SendMarketRows();
        if (manual && !fresh) Post(new { type = "ahInfo", text = "Os preços já estão em dia. A Blizzard atualiza mais ou menos de hora em hora." });
        if (fresh) MarketAlert(h);
        VigiaAlert(h);
        await SendFriendsList();
    }

    /// <summary>The wish list with the current cheapest price of each item (and the names for the search box).</summary>
    void SendVigia(bool withNames)
    {
        var snap = settings.AhHouse is int h ? market.GetSnapshot(h) : null;
        Post(new
        {
            type = "ahVigia",
            max = Market.VigiaMax,
            atualizado = snap?.LastModified.ToLocalTime().ToString("dd/MM HH:mm"),
            lista = settings.AhVigia.Select(v =>
            {
                Price? p = null;
                snap?.Prices.TryGetValue(v.item, out p);
                return new { v.item, v.nome, v.tipo, v.preco, agora = p?.Min, aVenda = p?.Qty ?? 0, bateu = Market.VigiaBateu(v, p) };
            }),
            nomes = withNames ? market.KnownItemNames().Concat(BagItemNames()).ToList() : null,
        });
    }

    /// <summary>Names of the items in the bags noted by the in-game addon (so any of your own items can be watched).</summary>
    IEnumerable<object> BagItemNames() => BagNames().Select(x => (object)new { x.id, x.nome });

    IEnumerable<(int id, string nome)> BagNames()
    {
        try
        {
            return Bags.Read(settings.AddOnsPath).SelectMany(c => c.bolsas.Concat(c.banco))
                .Where(i => !i.vinc && i.nome.Length > 0).GroupBy(i => i.id).Select(g => (g.Key, g.First().nome)).ToList();
        }
        catch { return Array.Empty<(int, string)>(); }
    }

    /// <summary>Windows warning when a wish-list item reaches the price; once until the price moves away again.</summary>
    void VigiaAlert(int house)
    {
        if (settings.AhVigia.Count == 0 || market.GetSnapshot(house) is not { } snap) return;
        var hits = new List<Market.Vigia>();
        var changed = false;
        foreach (var v in settings.AhVigia)
        {
            snap.Prices.TryGetValue(v.item, out var p);
            var hit = Market.VigiaBateu(v, p);
            if (hit && !v.avisado) { hits.Add(v); v.avisado = true; changed = true; }
            else if (!hit && v.avisado && p != null) { v.avisado = false; changed = true; }
        }
        if (changed) settings.Save();
        if (hits.Count == 0) return;
        static string G(long c) => c >= 10000 ? $"{c / 10000}g {c / 100 % 100}s" : c >= 100 ? $"{c / 100}s {c % 100}c" : $"{c}c";
        tray.ShowBalloonTip(10000, "Lista de desejos: chegou no seu preço!",
            string.Join("\n", hits.Select(v => $"{(v.tipo == "vender" ? "Vender" : "Comprar")} {v.nome}: {G(snap.Prices[v.item].Min)} (você queria {(v.tipo == "vender" ? "≥" : "≤")} {G(v.preco)})")),
            ToolTipIcon.Info);
        Post(new { type = "ahInfo", text = "Lista de desejos: " + string.Join(", ", hits.Select(v => v.nome)) + " chegou no seu preço!" });
        SendVigia(withNames: false);
    }

    void MarketAlert(int house)
    {
        if (settings.AhAlertGold <= 0) return;
        var nowHour = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 3600;
        var best = market.Compute(house, settings.AhProfessions)
            .Where(r => r.lucro >= settings.AhAlertGold * 10000L && r.aVenda > 0)
            .Where(r => !settings.AhAlerted.TryGetValue(r.receita, out var at) || nowHour - at >= 6)
            .OrderByDescending(r => r.lucro).Take(3).ToList();
        if (best.Count == 0) return;
        foreach (var r in best) settings.AhAlerted[r.receita] = nowHour;
        foreach (var k in settings.AhAlerted.Where(k => nowHour - k.Value > 48).Select(k => k.Key).ToList()) settings.AhAlerted.Remove(k);
        settings.Save();
        static string G(long c) => c >= 10000 ? $"{c / 10000}g {c / 100 % 100}s" : $"{c / 100}s {c % 100}c";
        tray.ShowBalloonTip(8000, "Mercado: craft com lucro!",
            string.Join("\n", best.Select(r => $"{r.nome}: +{G(r.lucro!.Value)}")), ToolTipIcon.Info);
    }

    static void OpenUrl(string? url)
    {
        if (url == null) return;
        if (!(url.StartsWith("https://github.com/") || url.StartsWith("https://git-scm.com/") || url.StartsWith("https://go.microsoft.com/")
              || url.StartsWith("https://develop.battle.net/"))) return;
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }
}
