using System.Threading.RateLimiting;
using Microsoft.AspNetCore.SignalR;

namespace web_tcg.Infrastructure;

/// <summary>Limite par joueur des appels de hub ; large pour le jeu, plus stricte pour le chat.</summary>
public sealed class HubRateLimit : IHubFilter, IDisposable
{
    private readonly PartitionedRateLimiter<(string Key, int Limit)> _limiter =
        PartitionedRateLimiter.Create<(string Key, int Limit), string>(x => RateLimitPartition.GetSlidingWindowLimiter(x.Key,
            _ => new SlidingWindowRateLimiterOptions { PermitLimit = x.Limit, Window = TimeSpan.FromSeconds(10), SegmentsPerWindow = 5, QueueLimit = 0 }));

    public async ValueTask<object?> InvokeMethodAsync(HubInvocationContext context, Func<HubInvocationContext, ValueTask<object?>> next)
    {
        var player = context.Context.UserIdentifier ?? context.Context.ConnectionId;
        var chat = context.HubMethodName == "SendChatMessage";
        using var lease = _limiter.AttemptAcquire(chat ? ($"chat:{player}", 8) : ($"hub:{player}", 80));
        if (!lease.IsAcquired) throw new HubException("Trop d'actions en peu de temps. Patientez quelques secondes.");
        return await next(context);
    }

    public void Dispose() => _limiter.Dispose();
}
