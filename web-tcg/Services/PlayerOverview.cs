using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Models.Pvp;

namespace web_tcg.Services
{
    /// <summary>Decks, bilan et dernières parties d'un joueur, pour le lobby et le profil.</summary>
    public static class PlayerOverview
    {
        public static async Task<PvpLobbyViewModel> LoadAsync(ApplicationDbContext db, string userId)
        {
            var decks =
                await db.Set<Deck>()
                    .AsNoTracking()
                    .Where(x => x.UserId == userId)
                    .OrderByDescending(x => x.UpdatedAt)
                    .Select(x => new PvpDeckOption(
                        x.Id,
                        x.Name,
                        x.LeaderCard.Name,
                        x.LeaderCard.ImageUrl,
                        x.LeaderCard.Region.Color,
                        x.Cards.Sum(c => c.Quantity)))
                    .ToListAsync();

            var player = await db.Users.AsNoTracking()
                .Where(x => x.Id == userId)
                .Select(x => new { x.UserName, x.AvatarUrl, x.XP })
                .FirstOrDefaultAsync();

            var finished = db.Set<GameMatch>().AsNoTracking()
                .Where(x => x.Status == web_tcg.Data.Enums.GameMatchStatus.Finished &&
                    (x.PlayerOneId == userId || x.PlayerTwoId == userId));

            var recent = await finished
                .OrderByDescending(x => x.FinishedAt)
                .Take(6)
                .Select(x => new
                {
                    x.WinnerUserId,
                    x.FinishedAt,
                    Opponent = db.Users
                        .Where(u => u.Id == (x.PlayerOneId == userId ? x.PlayerTwoId : x.PlayerOneId))
                        .Select(u => new { u.UserName, u.IsBot })
                        .FirstOrDefault()
                })
                .ToListAsync();

            return new PvpLobbyViewModel
            {
                Username = player?.UserName ?? "Joueur",
                AvatarUrl = player?.AvatarUrl,
                XP = player?.XP ?? 0,
                Decks = decks,
                Played = await finished.CountAsync(),
                Wins = await finished.CountAsync(x => x.WinnerUserId == userId),
                Recent = recent.Select(x => new PvpMatchSummary(
                    x.Opponent?.IsBot == true ? "IA" : x.Opponent?.UserName ?? "Joueur supprimé",
                    x.WinnerUserId == null ? null : x.WinnerUserId == userId,
                    x.FinishedAt)).ToList()
            };
        }
    }
}
