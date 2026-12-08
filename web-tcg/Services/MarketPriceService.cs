using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Models.Market;

namespace web_tcg.Services;

public sealed class MarketPriceService(ApplicationDbContext context)
{
    public async Task<MarketPriceViewModel> GetAsync(int cardId, int days = 90)
    {
        days = days is 7 or 30 ? days : 90;
        // Une variante est une carte physique distincte : ne pas mélanger ses ventes à celles de la carte normale.
        var sold = context.MarketAuctions.AsNoTracking()
            .Where(x => x.CardId == cardId && x.Status == AuctionStatus.Sold && x.ClosedAt != null);
        var summary = await sold.GroupBy(x => x.CardId)
            .Select(g => new { Average = g.Average(x => x.CurrentPrice), Count = g.Count(),
                Min = g.Min(x => x.CurrentPrice), Max = g.Max(x => x.CurrentPrice) }).SingleOrDefaultAsync();
        decimal? last = null, median = null;
        if (summary != null)
        {
            last = await sold.OrderByDescending(x => x.ClosedAt).Select(x => x.CurrentPrice).FirstAsync();
            // Un ou deux prix centraux selon la parité : la médiane reste calculée par la base.
            var middle = await sold.OrderBy(x => x.CurrentPrice).Select(x => x.CurrentPrice)
                .Skip((summary.Count - 1) / 2).Take(summary.Count % 2 == 0 ? 2 : 1).ToListAsync();
            median = middle.Average();
        }
        var since = DateTime.UtcNow.Date.AddDays(1 - days);
        var points = await sold.Where(x => x.ClosedAt >= since).GroupBy(x => x.ClosedAt!.Value.Date)
            .OrderBy(g => g.Key).Select(g => new MarketPricePoint {
                Date = g.Key, AveragePrice = g.Average(x => x.CurrentPrice), SaleCount = g.Count()
            }).ToListAsync();
        return new MarketPriceViewModel { CardId = cardId, AveragePrice = summary?.Average,
            SaleCount = summary?.Count ?? 0, Points = points, Days = days,
            LastPrice = last, MedianPrice = median, MinPrice = summary?.Min, MaxPrice = summary?.Max };
    }
}
