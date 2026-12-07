using System.Security.Claims;
using System.Security.Cryptography;

namespace web_tcg.Infrastructure;

public static class SecurityHeaders
{
    public const long MaxBodyBytes = 10 * 1024 * 1024;

    public static string Nonce(HttpContext context)
    {
        if (context.Items["csp-nonce"] is not string nonce)
            context.Items["csp-nonce"] = nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(18));
        return nonce;
    }

    // style-src garde 'unsafe-inline' : attributs style des vues et des cartes.
    // img-src autorise https : une illustration saisie par un admin peut être externe.
    public static string ContentSecurityPolicy(string nonce) =>
        "default-src 'self'; " +
        $"script-src 'self' 'nonce-{nonce}'; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
        "font-src 'self' data: https://fonts.gstatic.com; " +
        "img-src 'self' data: blob: https:; " +
        "media-src 'self' blob:; " +
        "connect-src 'self'; " +
        "object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

    /// <summary>
    /// En-têtes, contrôle d'origine des hubs et journal des refus. À placer après l'authentification.
    /// </summary>
    public static IApplicationBuilder UseSecurityBoundary(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;
            headers.ContentSecurityPolicy = ContentSecurityPolicy(Nonce(context));
            headers.XContentTypeOptions = "nosniff";
            headers.XFrameOptions = "DENY";
            headers["Referrer-Policy"] = "no-referrer";
            headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
            headers["Cross-Origin-Opener-Policy"] = "same-origin";
            headers["Cross-Origin-Resource-Policy"] = "same-origin";
            // Une réponse propre à un joueur ne doit rester dans aucun cache.
            if (context.User.Identity?.IsAuthenticated == true && string.IsNullOrEmpty(headers.CacheControl)
                && context.Response.ContentType is { } type && (type.StartsWith("text/html") || type.Contains("json")))
                headers.CacheControl = "no-store";
            return Task.CompletedTask;
        });

        // SameSite=Lax laisse passer un sous-domaine voisin : un WebSocket doit venir de notre origine.
        if (context.Request.Path.StartsWithSegments("/hubs") && !IsSameOrigin(context.Request))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
        }
        // Refus net avant lecture, au lieu d'une erreur 500 quand Kestrel coupe le corps.
        else if (context.Request.ContentLength > MaxBodyBytes)
        {
            context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
        }
        else await next(context);

        var request = context.Request;
        var status = context.Response.StatusCode;
        var adminWrite = request.Path.StartsWithSegments("/Admin") && !HttpMethods.IsGet(request.Method);
        if (status is 403 or 429 || adminWrite)
            context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("Security").LogWarning(
                "{Event} {Method} {Path} {Status} user={UserId} ip={Ip}", adminWrite ? "admin-write" : "denied",
                // Valeurs du client : sans saut de ligne, pour ne pas forger de fausses entrées de journal.
                request.Method.Replace("\r", "").Replace("\n", ""), request.Path.Value?.Replace("\r", "").Replace("\n", ""), status,
                context.User.FindFirstValue(ClaimTypes.NameIdentifier), context.Connection.RemoteIpAddress);
    });

    public static bool IsSameOrigin(HttpRequest request)
    {
        var origin = request.Headers.Origin.ToString();
        // Les clients hors navigateur n'envoient pas Origin et n'ont pas les cookies d'une victime.
        return origin.Length == 0 || Uri.TryCreate(origin, UriKind.Absolute, out var uri)
            && string.Equals(uri.Authority, request.Host.Value, StringComparison.OrdinalIgnoreCase);
    }
}
