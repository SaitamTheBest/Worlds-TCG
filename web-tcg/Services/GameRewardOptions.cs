namespace web_tcg.Services
{
    public sealed class GameRewardOptions
    {
        public int WinXp { get; set; } = 100;
        public decimal WinCardBalance { get; set; } = 10m;
        // Abandon ou temps écoulé avant ce tour : aucune récompense (sinon deux comptes la répètent sans jouer).
        public int MinTurnsForForfeitReward { get; set; } = 6;

        public (int Xp, decimal CardBalance) Earned(web_tcg.Data.Enums.GameEndReason? reason, int turn) =>
            reason != web_tcg.Data.Enums.GameEndReason.LeaderDefeated && turn < MinTurnsForForfeitReward
                ? (0, 0m) : (WinXp, WinCardBalance);
    }
}