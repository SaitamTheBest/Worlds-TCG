namespace web_tcg.Models.Pvp
{
    public sealed record PvpDeckOption(Guid Id, string Name, string LeaderName, string? LeaderImageUrl, string RegionColor, int CardCount);

    /// <summary>Won vaut null quand la partie s'est terminée sans vainqueur.</summary>
    public sealed record PvpMatchSummary(string Opponent, bool? Won, DateTime? FinishedAt);

    public sealed class PvpLobbyViewModel
    {
        public string Username { get; init; } = string.Empty;
        public string? AvatarUrl { get; init; }
        public int XP { get; init; }
        public int Played { get; init; }
        public int Wins { get; init; }
        public IReadOnlyList<PvpDeckOption> Decks { get; init; } = Array.Empty<PvpDeckOption>();
        public IReadOnlyList<PvpMatchSummary> Recent { get; init; } = Array.Empty<PvpMatchSummary>();
    }
}
