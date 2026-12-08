using System.ComponentModel.DataAnnotations;
using web_tcg.Data.Entities;
using web_tcg.Data.Enums;
using web_tcg.Models.Card;

namespace web_tcg.Models.Market;

/// <summary>Critères lus dans l'URL ; les valeurs inconnues sont ignorées côté serveur.</summary>
public sealed class MarketQuery
{
    public string Search { get; set; } = string.Empty;
    public string Seller { get; set; } = string.Empty;
    public int? Set { get; set; }
    public CardRarity? Rarity { get; set; }
    public CardType? Type { get; set; }
    public CardArtType? Art { get; set; }
    public decimal? Min { get; set; }
    public decimal? Max { get; set; }
    public string Ending { get; set; } = string.Empty;
    public bool NoBids { get; set; }
    public string Sort { get; set; } = string.Empty;
    /// <summary>Sous-onglet : mes enchères, mes ventes ou type de transaction.</summary>
    public string State { get; set; } = string.Empty;
    public int Page { get; set; } = 1;

    public int FilterCount => new object?[] { Set, Rarity, Type, Art, Min, Max }.Count(x => x != null)
        + (Seller.Length > 0 ? 1 : 0) + (Ending.Length > 0 ? 1 : 0) + (NoBids ? 1 : 0);

    public Dictionary<string, string> ToRoute(int? page = null, string? without = null)
    {
        var values = new (string Key, string? Value)[] {
            ("search", Search), ("seller", Seller), ("set", Set?.ToString()), ("rarity", Rarity?.ToString()),
            ("type", Type?.ToString()), ("art", Art?.ToString()),
            ("min", Min?.ToString("0", System.Globalization.CultureInfo.InvariantCulture)),
            ("max", Max?.ToString("0", System.Globalization.CultureInfo.InvariantCulture)),
            ("ending", Ending), ("nobids", NoBids ? "true" : null), ("sort", Sort), ("state", State),
            ("page", (page ?? Page) > 1 ? (page ?? Page).ToString() : null) };
        return values.Where(x => !string.IsNullOrEmpty(x.Value) && x.Key != without).ToDictionary(x => x.Key, x => x.Value!);
    }
}

public sealed class MarketIndexViewModel
{
    public const int PageSize = 24;
    public string Mode { get; init; } = "market";
    public MarketQuery Query { get; init; } = new();
    public int Total { get; init; }
    public List<MarketListingViewModel> Listings { get; init; } = new();
    public MarketHeaderViewModel Header { get; init; } = new();
    public List<(int Id, string Code, string Name)> Sets { get; init; } = new();
    public List<string> Suggestions { get; init; } = new();
    public int Pages => Math.Max(1, (Total + PageSize - 1) / PageSize);
    public string Action => Mode == "sales" ? "MySales" : Mode == "history" ? "History" : Mode == "bids" ? "MyBids" : "Index";
    public string Title => Mode == "sales" ? "Mes ventes" : Mode == "history" ? "Transactions" : Mode == "bids" ? "Mes enchères" : "Salle des ventes";
}

public sealed class MarketHeaderViewModel
{
    public string Active { get; init; } = "market";
    public decimal Available { get; init; }
    public decimal Reserved { get; init; }
    public int Leading { get; init; }
    public int ActiveSales { get; init; }
    public int OpenAuctions { get; init; }
}

public sealed class MarketListingViewModel
{
    public MarketAuction Auction { get; init; } = null!;
    public CardViewModel Card { get; init; } = null!;
    public bool IsSeller { get; init; }
    public bool IsHighestBidder { get; init; }
    public bool HasBid { get; init; }
    public int BidCount { get; init; }
    public bool IsOpen => Auction.Status == AuctionStatus.Active && Auction.EndsAt > DateTime.UtcNow;
    public string Status => Auction.Status switch
    {
        AuctionStatus.Sold => "Vendue", AuctionStatus.Unsold => "Sans enchère",
        AuctionStatus.Cancelled => "Annulée", _ => Auction.EndsAt <= DateTime.UtcNow ? "Clôture en cours" : "En cours"
    };
    /// <summary>Situation du joueur : libellé, icône Lucide et ton (jamais la couleur seule).</summary>
    public (string Label, string Icon, string Tone) Standing => Auction.Status switch
    {
        AuctionStatus.Sold when IsHighestBidder => ("Remportée", "trophy", "win"),
        AuctionStatus.Sold when IsSeller => ("Vendue", "check", "win"),
        AuctionStatus.Sold when HasBid => ("Perdue", "x", "lost"),
        AuctionStatus.Sold => ("Terminée", "check", "idle"),
        AuctionStatus.Unsold => ("Sans enchère", "undo-2", "idle"),
        AuctionStatus.Cancelled => ("Annulée", "ban", "idle"),
        _ when Auction.EndsAt <= DateTime.UtcNow => ("Clôture en cours", "loader", "idle"),
        _ when IsSeller => ("Votre vente", "tag", "mine"),
        _ when IsHighestBidder => ("Vous êtes en tête", "crown", "win"),
        _ when HasBid => ("Dépassée", "trending-down", "lost"),
        _ when Auction.HighestBidderId == null => ("Aucune mise", "gavel", "idle"),
        _ => ("En cours", "gavel", "idle")
    };
    public decimal MinimumBid => Auction.HighestBidderId == null ? Auction.StartingPrice : Auction.CurrentPrice + 1;
}

public sealed class MarketDetailViewModel
{
    public MarketPriceViewModel MarketPrice { get; init; } = new();
    public MarketListingViewModel Listing { get; init; } = null!;
    public decimal AvailableBalance { get; init; }
    public int Bidders { get; init; }
    public string CardSetName { get; init; } = string.Empty;
    public List<MarketBid> Bids { get; init; } = new();
}

public sealed class CreateAuctionInput
{
    [Range(1, int.MaxValue, ErrorMessage="Choisissez une carte à vendre.")] public int CardId { get; set; }
    [Range(typeof(decimal), "1", "999999999", ErrorMessage="Le prix de départ doit être compris entre 1 et 999 999 999.")]
    [Microsoft.AspNetCore.Mvc.ModelBinder(BinderType=typeof(MarketPriceModelBinder))]
    [web_tcg.Models.Balance.WholeCurrency]
    public decimal StartingPrice { get; set; } = 1;
    public int DurationHours { get; set; } = 24;
    [Range(1, 2880)] public int? DurationMinutes { get; set; }
}

public sealed class CreateAuctionViewModel
{
    public CreateAuctionInput Input { get; init; } = new();
    public List<(CardViewModel Card, int Quantity)> Cards { get; init; } = new();
    public MarketHeaderViewModel Header { get; init; } = new() { Active = "create" };
    public string Search { get; init; } = string.Empty;
    public int Page { get; init; } = 1;
    public bool HasNext { get; init; }
}

public sealed class MarketBidInput { public decimal Amount { get; set; } }
