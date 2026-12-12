using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using System.Net;
using Microsoft.AspNetCore.SignalR;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Game;
using web_tcg.Game.Effects;
using web_tcg.Game.Engine;
using web_tcg.Hubs;
using web_tcg.Services;
using Prometheus;
using web_tcg.Infrastructure;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    // Au-dessus du plus gros envoi légitime (illustration admin de 8 Mo).
    options.Limits.MaxRequestBodySize = SecurityHeaders.MaxBodyBytes;
});
var monitoringEnabled = builder.Configuration.GetValue<bool>("Monitoring:Enabled");
if (monitoringEnabled) {
    builder.Services.AddMetricServer(options => options.Port = 9091);
    builder.Services.AddSingleton<DatabaseMetricsInterceptor>();
    builder.Services.AddHostedService<ApplicationMetricsWorker>();
}
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHttpClient(LatestReleaseService.ClientName,client => {
    client.Timeout = TimeSpan.FromSeconds(2);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("Worlds-TCG/1.0");
    client.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
    client.DefaultRequestHeaders.Add("X-GitHub-Api-Version","2022-11-28");
});
builder.Services.AddSingleton<LatestReleaseService>();

// Add services to the container.
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
if (!string.IsNullOrWhiteSpace(builder.Configuration["Database:Host"]))
    connectionString = new Npgsql.NpgsqlConnectionStringBuilder
    {
        Host = builder.Configuration["Database:Host"], Database = builder.Configuration["Database:Name"],
        Username = builder.Configuration["Database:User"], Password = builder.Configuration["Database:Password"]
    }.ConnectionString;
builder.Services.AddDbContext<ApplicationDbContext>((services,options) => {
    options.UseNpgsql(connectionString ?? throw new InvalidOperationException("Database non configurée."));
    if (monitoringEnabled) options.AddInterceptors(services.GetRequiredService<DatabaseMetricsInterceptor>());
});

builder.Services
    .AddIdentity<ApplicationUser, IdentityRole>(options =>
    {
        options.Password.RequiredLength = 10;
        options.Password.RequireDigit = false;
        options.Password.RequireLowercase = false;
        options.Password.RequireUppercase = false;
        options.Password.RequireNonAlphanumeric = false;

        options.User.RequireUniqueEmail = true;

        options.SignIn.RequireConfirmedAccount = false;
        options.SignIn.RequireConfirmedEmail = false;

        options.Lockout.AllowedForNewUsers = true;
        options.Lockout.MaxFailedAccessAttempts = 5;
        options.Lockout.DefaultLockoutTimeSpan =
            TimeSpan.FromMinutes(5);
    })
    .AddEntityFrameworkStores<ApplicationDbContext>()
    .AddDefaultTokenProviders()
    .AddPasswordValidator<CommonPasswordValidator>();

// Activé par la production HTTPS ; le Compose local reste utilisable en http://localhost.
var secureCookies = builder.Configuration.GetValue<bool>("Security:SecureCookies");
if (secureCookies)
{
    builder.Services.Configure<Microsoft.AspNetCore.Antiforgery.AntiforgeryOptions>(o =>
    { o.Cookie.Name = "__Host-WorldsTCG.Csrf"; o.Cookie.SecurePolicy = CookieSecurePolicy.Always; });
    builder.Services.Configure<Microsoft.AspNetCore.Mvc.CookieTempDataProviderOptions>(o =>
    { o.Cookie.Name = "__Host-WorldsTCG.TempData"; o.Cookie.SecurePolicy = CookieSecurePolicy.Always; });
}

builder.Services.ConfigureApplicationCookie(options =>
{
    options.Cookie.Name = "WorldsTCG.Auth";

    options.LoginPath = "/Auth";
    options.AccessDeniedPath = "/Auth";

    // Le cookie persistant "Se souvenir de moi"
    // sera valable pendant 60 jours.
    options.ExpireTimeSpan = TimeSpan.FromDays(60);

    // À chaque utilisation du site, la durée du cookie
    // est renouvelée si nécessaire.
    options.SlidingExpiration = true;

    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Lax;

    options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    if (secureCookies)
    {
        options.Cookie.Name = "__Host-WorldsTCG.Auth";
        options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    }
});

builder.Services.Configure<DataProtectionTokenProviderOptions>(o => o.TokenLifespan = TimeSpan.FromMinutes(30));
builder.Services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.FromMinutes(5));
var protection = builder.Services.AddDataProtection().SetApplicationName("WorldsTCG");
if (builder.Configuration["DataProtection:KeysPath"] is { Length: > 0 } keysPath)
    protection.PersistKeysToFileSystem(new DirectoryInfo(keysPath));
builder.Services.Configure<MailOptions>(builder.Configuration.GetSection("Email"));
builder.Services.Configure<PublicSiteOptions>(builder.Configuration.GetSection("PublicSite"));
builder.Services.AddScoped<ITransactionalEmailSender, TransactionalEmailSender>();
builder.Services.AddScoped<PasswordRecoveryService>();
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    if (IPAddress.TryParse(builder.Configuration["ReverseProxy:KnownProxy"], out var proxy)) o.KnownProxies.Add(proxy);
});
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (context, cancellation) =>
        await context.HttpContext.Response.WriteAsJsonAsync(
            new { success = false, message = "Trop de demandes. Réessayez dans quelques minutes." }, cancellation);
    static string Ip(HttpContext context) => context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    RateLimitPartition<string> Window(string key, string setting, int fallback, TimeSpan window) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        { PermitLimit = builder.Configuration.GetValue($"RateLimiting:{setting}", fallback), Window = window, QueueLimit = 0 });
    // Le verrouillage Identity protège un compte ; ces fenêtres freinent un attaquant qui change de compte.
    o.AddPolicy("login", context => Window(Ip(context), "LoginPer5Minutes", 20, TimeSpan.FromMinutes(5)));
    o.AddPolicy("register", context => Window(Ip(context), "RegisterPerHour", 10, TimeSpan.FromHours(1)));
    // Toutes les écritures, par compte (par adresse si anonyme). Les lectures restent libres.
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
        HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method)
            || context.Request.Path.StartsWithSegments("/hubs")
            ? RateLimitPartition.GetNoLimiter("read")
            : Window(context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? Ip(context), "WritesPerMinute", 120, TimeSpan.FromMinutes(1)));
    o.AddPolicy("password-recovery", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(15), QueueLimit = 0 }));
    // Support, par joueur ; réglable via RateLimiting:SupportTicketsPerHour / SupportRepliesPerHour.
    string Player(HttpContext c) => c.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? Ip(c);
    o.AddPolicy("support-create", c => Window(Player(c), "SupportTicketsPerHour", 5, TimeSpan.FromHours(1)));
    o.AddPolicy("support-reply", c => Window(Player(c), "SupportRepliesPerHour", 30, TimeSpan.FromHours(1)));
});
builder.Services.Configure<SupportGitHubOptions>(builder.Configuration.GetSection("Support:GitHub"));
builder.Services.AddHttpClient(GitHubSupportClient.ClientName, c => {
    c.Timeout = TimeSpan.FromSeconds(15);
    c.DefaultRequestHeaders.UserAgent.ParseAdd("Worlds-TCG-Support/1.0");
    c.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
    c.DefaultRequestHeaders.Add("X-GitHub-Api-Version", "2022-11-28");
});
builder.Services.AddSingleton<IGitHubSupportClient, GitHubSupportClient>();
builder.Services.AddScoped<SupportService>();
builder.Services.AddScoped<SupportWebhookProcessor>();
builder.Services.AddScoped<SupportSyncRunner>();
builder.Services.AddHostedService<SupportSyncWorker>();
builder.Services.AddSingleton<HubRateLimit>();
builder.Services.AddSignalR(options => options.AddFilter<HubRateLimit>());
builder.Services.AddScoped<MarketService>();
builder.Services.AddScoped<FriendsService>();
builder.Services.AddScoped<FriendDuelService>();
builder.Services.AddHostedService<FriendDuelExpiryWorker>();
builder.Services.AddHostedService<MarketSettlementWorker>();

builder.Services.AddScoped<BoosterRarityGenerator>();
builder.Services.AddScoped<BoosterGenerator>();
builder.Services.AddScoped<BoosterCardSelectionService>();
builder.Services.AddScoped<CardCollectionService>();
builder.Services.AddScoped<BoosterCardSelectionService>();
builder.Services.AddScoped<NotificationService>();
builder.Services.AddScoped<CardBalanceRealtimeService>();

builder.Services.AddHostedService<BalanceRewardService>();

// Moteur de jeu
builder.Services.AddOptions<GameRewardOptions>()
    .Bind(builder.Configuration.GetSection("GameRewards"))
    .Validate(options => options.WinCardBalance >= 0 && options.WinCardBalance == decimal.Truncate(options.WinCardBalance),
        "La récompense de monnaie marché doit être un entier positif ou nul.")
    .ValidateOnStart();

builder.Services.AddScoped<DeckValidationService>();
builder.Services.AddScoped<CardPresentationService>();
builder.Services.AddScoped<BotDeckSetupService>();
builder.Services.AddScoped<GameStateFactory>();
builder.Services.AddScoped<GameStateRepository>();
builder.Services.AddScoped<GameStateProjector>();
builder.Services.AddScoped<GameAiService>();
builder.Services.AddScoped<GameService>();
builder.Services.AddSingleton<GameMatchLockProvider>();
builder.Services.AddSingleton<MatchmakingService>();

builder.Services.AddScoped<GameTargetResolver>();
builder.Services.AddScoped<GameConditionEvaluator>();
builder.Services.AddScoped<GameEffectEngine>();
builder.Services.AddScoped<GameEngine>();

builder.Services.AddScoped<IGameEffectHandler, DamageEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, HealEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, DrawCardsEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, DiscardCardsEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, GainMoneyEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, LoseMoneyEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, StealMoneyEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, BlockEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, PrisonEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, ShieldEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, StealthEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, ExtraAttackEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, DamageMultiplierEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, HealthBonusEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, DamageBonusEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, ReviveEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, DestroyLocationEffectHandler>();
builder.Services.AddScoped<IGameEffectHandler, KnockOutEffectHandler>();

builder.Services.AddControllersWithViews();
builder.Services.AddRazorPages();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var services = scope.ServiceProvider;

    var dbContext = services.GetRequiredService<ApplicationDbContext>();
    var roleManager = services.GetRequiredService<RoleManager<IdentityRole>>();
    var logger = services.GetRequiredService<ILogger<Program>>();

    try
    {
        dbContext.Database.Migrate();

        // Seed le rôle Admin s'il n'existe pas
        if (!await roleManager.RoleExistsAsync("Admin"))
        {
            await roleManager.CreateAsync(new IdentityRole("Admin"));
            logger.LogInformation("Rôle Admin créé avec succès.");
        }

        // Seed du compte bot et de son deck, utilisés pour
        // les parties contre l'IA.
        var userManager =
            services.GetRequiredService<UserManager<ApplicationUser>>();

        var botUser =
            await userManager.FindByNameAsync("AI_BOT");

        if (botUser == null)
        {
            botUser =
                new ApplicationUser
                {
                    UserName = "AI_BOT",
                    Email = "ai-bot@worlds-tcg.local",
                    EmailConfirmed = true,
                    IsBot = true
                };

            var createResult =
                await userManager.CreateAsync(
                    botUser,
                    Guid.NewGuid().ToString("N") + "Aa1!");

            if (createResult.Succeeded)
            {
                logger.LogInformation(
                    "Compte bot IA créé avec succès.");
            }
            else
            {
                logger.LogError(
                    "Impossible de créer le compte bot IA : {Errors}",
                    string.Join(
                        ", ",
                        createResult.Errors.Select(x => x.Description)));
                botUser = null;
            }
        }

        if (botUser != null && !string.IsNullOrEmpty(botUser.Id))
            await services.GetRequiredService<BotDeckSetupService>().EnsureAsync(botUser.Id);
    }
    catch (Exception ex)
    {
        logger.LogError(
            ex,
            "Une erreur est survenue lors de l'initialisation de la base de données.");

        throw;
    }
}

app.UseForwardedHeaders();
app.UseExceptionHandler("/Error/500");
app.UseStatusCodePagesWithReExecute("/Error/{0}");
app.UseHttpsRedirection();
app.UseRouting();
if (monitoringEnabled) app.UseHttpMetrics();
app.UseAuthentication();
app.UseSecurityBoundary();
app.UseRateLimiter();
app.UseAuthorization();

// Middleware pour rediriger les utilisateurs non authentifiés
app.Use(async (context, next) =>
{
    var path = context.Request.Path.Value?.ToLowerInvariant() ?? "";
    var logger = context.RequestServices.GetRequiredService<ILogger<Program>>();

    // WHITELIST des routes publiques (ne pas rediriger)
    // Ces routes sont accessibles sans authentification
    var publicRoutes = new[] 
    { 
        "/health",
        "/api/webhooks",          // authentifié par signature HMAC, pas par cookie
        "/auth",                  // Page d'authentification
        "/lib",                   // Librairies
        "/css",                   // Styles
        "/js",                    // Scripts
        "/images",                // Images
        "/favicon",               // Favicon
        "/error",                 // Page d'erreur
        "/",                      // Racine (Home)
        "/home",                  // Home page
    };

    bool isPublicRoute = publicRoutes.Any(route => 
        path == route || path.StartsWith(route.TrimEnd('/') + "/")
    );

    // Si c'est une route publique, laisser passer directement
    if (isPublicRoute || context.GetEndpoint() == null)
    {
        await next();
        return;
    }

    // Si l'utilisateur n'est pas authentifié ET tente d'accéder à une route protégée
    // Le système d'Identity se chargera de la redirection vers LoginPath (/Auth)
    // Ce middleware est juste un filet de sécurité supplémentaire
    if (context.User.Identity?.IsAuthenticated != true)
    {
        // Laisser Identity gérer la redirection via l'attribut [Authorize]
        // ou notre middleware personnalisé
        logger.LogWarning($"❌ Tentative d'accès non authentifiée à : {path}");
        context.Response.Redirect("/Auth");
        return;
    }

    // Utilisateur authentifié, continuer
    await next();
});

app.UseStaticFiles();

app.MapGet("/health", async (ApplicationDbContext db, CancellationToken cancellation) =>
    await db.Database.CanConnectAsync(cancellation) ? Results.Ok(new { status = "healthy" }) : Results.StatusCode(503));
app.MapStaticAssets();

app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}")
    .WithStaticAssets();

app.MapRazorPages()
   .WithStaticAssets();

app.MapHub<web_tcg.Hubs.BalanceHub>("/hubs/balance");
app.MapHub<NotificationHub>("/hubs/notifications");
app.MapHub<CardBalanceHub>("/hubs/card-balance");
app.MapHub<MarketHub>("/hubs/market");
app.MapHub<web_tcg.Hubs.FriendsHub>("/hubs/friends");
app.MapHub<GameHub>("/hubs/game");
app.MapHub<LobbyHub>("/hubs/lobby");

app.Run();
