using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DiscordLite;

static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}

sealed class MainForm : Form
{
    const string AssetHost = "discordlite.local";
    static readonly Color Dark = Color.FromArgb(13, 13, 15);

    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Dark };

    public MainForm()
    {
        Text = "Discord Lite";
        Size = new Size(1280, 800);
        MinimumSize = new Size(800, 500);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Dark;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        Controls.Add(web);

        Load += async (_, _) => await InitAsync();
        Resize += (_, _) => UpdateMemoryTarget();
        Activated += (_, _) => { isActive = true; UpdateMemoryTarget(); };
        Deactivate += (_, _) => { isActive = false; UpdateMemoryTarget(); };
    }

    static readonly string BrowserArgs =
        "--disable-features=" + string.Join(",",
            "WebRtcAllowInputVolumeAdjustment",
            "Translate", "OptimizationHints", "MediaRouter", "BackForwardCache",
            "SpareRendererForSitePerProcess", "AutofillServerCommunication",
            "msSmartScreenProtection", "msEdgeShoppingAssistant", "msEdgeCollections",
            "msWebOOUI", "msPdfOOUI", "msImplicitSignin") +
        " --autoplay-policy=no-user-gesture-required" +
        " --disable-background-networking" +
        " --disable-component-update" +
        " --disable-default-apps" +
        " --disable-domain-reliability" +
        " --disable-breakpad" +
        " --no-pings" +
        " --process-per-site";

    async Task InitAsync()
    {
        try
        {
            var dataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DiscordLite");
            var options = new CoreWebView2EnvironmentOptions(BrowserArgs);
            env = await CoreWebView2Environment.CreateAsync(null, dataDir, options);
            await web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex)
        {
            MessageBox.Show("Could not start WebView2:\n\n" + ex.Message, "Discord Lite",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        var core = web.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsSwipeNavigationEnabled = false;
        core.Settings.IsPinchZoomEnabled = false;

        string[] blocked =
        [
            "https://discord.com/api/v*/science*",
            "https://discord.com/api/v*/metrics*",
            "https://discord.com/api/v*/track*",
            "https://discord.com/error-reporting-proxy/*",
            "https://*.sentry.io/*",
        ];
        foreach (var pattern in blocked)
            core.AddWebResourceRequestedFilter(pattern, CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_, e) =>
            e.Response = env!.CreateWebResourceResponse(null, 204, "No Content", "");

        core.SetVirtualHostNameToFolderMapping(AssetHost,
            Path.Combine(AppContext.BaseDirectory, "assets"),
            CoreWebView2HostResourceAccessKind.Allow);

        await core.CallDevToolsProtocolMethodAsync("Page.enable", "{}");
        await core.CallDevToolsProtocolMethodAsync("Page.setBypassCSP", "{\"enabled\":true}");

        var cssPath = Path.Combine(AppContext.BaseDirectory, "theme.css");
        if (File.Exists(cssPath))
        {
            var css = File.ReadAllText(cssPath);
            var script =
                "(() => { const css = " + JsonSerializer.Serialize(css) + ";" +
                "const add = () => { if (document.getElementById('discordlite-theme')) return;" +
                "const s = document.createElement('style'); s.id = 'discordlite-theme'; s.textContent = css;" +
                "(document.head || document.documentElement).appendChild(s); };" +
                "if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add(); })();";
            await core.AddScriptToExecuteOnDocumentCreatedAsync(script);
        }

        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            OpenExternal(e.Uri);
        };

        core.NavigationStarting += (_, e) =>
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) &&
                (uri.Scheme == "http" || uri.Scheme == "https") && !IsDiscordHost(uri.Host))
            {
                e.Cancel = true;
                OpenExternal(e.Uri);
            }
        };

        core.PermissionRequested += (_, e) =>
        {
            var fromDiscord = Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) && IsDiscordHost(u.Host);
            if (fromDiscord && e.PermissionKind is CoreWebView2PermissionKind.Notifications
                    or CoreWebView2PermissionKind.Microphone
                    or CoreWebView2PermissionKind.Camera)
            {
                e.State = CoreWebView2PermissionState.Allow;
                e.SavesInProfile = true;
            }
        };

        await core.AddScriptToExecuteOnDocumentCreatedAsync(
            "(() => { let n = 0; const t = setInterval(() => {" +
            "if (++n > 60 || location.pathname !== '/channels/@me') return clearInterval(t);" +
            "const a = document.querySelector('ul[aria-label=\"Direct Messages\"] a[href^=\"/channels/@me/\"]');" +
            "if (a) { a.click(); clearInterval(t); } }, 500); })();");

        core.WebMessageReceived += async (_, e) =>
        {
            string? msg = null;
            try { msg = e.TryGetWebMessageAsString(); } catch { }
            if (msg != "dl-logout") return;
            await core.Profile.ClearBrowsingDataAsync(
                CoreWebView2BrowsingDataKinds.AllDomStorage | CoreWebView2BrowsingDataKinds.Cookies);
            core.Navigate("https://discord.com/login");
        };

        var litePath = Path.Combine(AppContext.BaseDirectory, "lite.js");
        if (File.Exists(litePath))
            await core.AddScriptToExecuteOnDocumentCreatedAsync(File.ReadAllText(litePath));

        themeWatcher = WatchFile("theme.css", async path =>
        {
            var css = File.ReadAllText(path);
            await core.ExecuteScriptAsync(
                "(() => { let s = document.getElementById('discordlite-theme');" +
                "if (!s) { s = document.createElement('style'); s.id = 'discordlite-theme'; document.head.appendChild(s); }" +
                "s.textContent = " + JsonSerializer.Serialize(css) + "; })();");
        });

        if (File.Exists(Path.Combine(AppContext.BaseDirectory, "debug.flag")))
        {
            evalWatcher = WatchFile("eval.js", async path =>
            {
                var result = await core.ExecuteScriptAsync(File.ReadAllText(path));
                File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "eval-result.json"), result);
            });
        }

        core.Navigate("https://discord.com/channels/@me");
    }

    FileSystemWatcher? themeWatcher, evalWatcher;
    CoreWebView2Environment? env;
    bool isActive = true;

    FileSystemWatcher WatchFile(string name, Func<string, Task> onChange)
    {
        var path = Path.Combine(AppContext.BaseDirectory, name);
        var w = new FileSystemWatcher(AppContext.BaseDirectory, name)
        {
            NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName,
        };
        var pending = false;
        void Fire()
        {
            if (pending) return;
            pending = true;
            BeginInvoke(async () =>
            {
                await Task.Delay(300);
                pending = false;
                try { if (File.Exists(path)) await onChange(path); } catch { /* ignore */ }
            });
        }
        w.Changed += (_, _) => Fire();
        w.Created += (_, _) => Fire();
        w.Renamed += (_, _) => Fire();
        w.EnableRaisingEvents = true;
        return w;
    }

    void UpdateMemoryTarget()
    {
        var core = web.CoreWebView2;
        if (core == null) return;
        var inUse = WindowState != FormWindowState.Minimized && isActive;
        core.MemoryUsageTargetLevel = inUse
            ? CoreWebView2MemoryUsageTargetLevel.Normal
            : CoreWebView2MemoryUsageTargetLevel.Low;
    }

    static bool IsDiscordHost(string host)
    {
        string[] allowed = ["discord.com", "discordapp.com", "discord.gg", "discord.new", AssetHost];
        return allowed.Any(a => host == a || host.EndsWith("." + a, StringComparison.OrdinalIgnoreCase));
    }

    static void OpenExternal(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != "http" && uri.Scheme != "https")) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch { /* ignore */ }
    }
}
