namespace web_tcg.Models.Market;

public sealed class MarketPriceViewModel
{
    public int CardId { get; init; }
    public bool CanSell { get; set; }
    public decimal? AveragePrice { get; init; }
    public int SaleCount { get; init; }
    public decimal? LastPrice { get; init; }
    public decimal? MedianPrice { get; init; }
    public decimal? MinPrice { get; init; }
    public decimal? MaxPrice { get; init; }
    public int Days { get; init; } = 90;
    public List<MarketPricePoint> Points { get; init; } = new();
}

public sealed class MarketPricePoint
{
    public DateTime Date { get; init; }
    public decimal AveragePrice { get; init; }
    public int SaleCount { get; init; }
}
