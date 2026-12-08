using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Models.Market;
using web_tcg.Services;

namespace web_tcg.Controllers;

[Authorize]
[Route("Market")]
public sealed class MarketController(ApplicationDbContext context, MarketService market, CardPresentationService presentation) : Controller
{
    private string UserId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpGet("")]
    public async Task<IActionResult> Index(MarketQuery query) => View("Index", await ListAsync("market",query));
    [HttpGet("MyBids")]
    public async Task<IActionResult> MyBids(MarketQuery query) => View("Index", await ListAsync("bids",query));
    [HttpGet("MySales")]
    public async Task<IActionResult> MySales(MarketQuery query) => View("Index", await ListAsync("sales",query));
    [HttpGet("History")]
    public async Task<IActionResult> History(MarketQuery query) => View("Index", await ListAsync("history",query));
    [HttpGet("Purchases")]
    public IActionResult Purchases() => RedirectToAction(nameof(History), new { state = "purchases" });
    [HttpGet("Listings")]
    public async Task<IActionResult> Listings(MarketQuery query, string mode = "market")
        => PartialView("_Listings", await ListAsync(mode,query));

    private async Task<MarketIndexViewModel> ListAsync(string mode, MarketQuery filter)
    {
        mode = mode is "sales" or "history" or "bids" ? mode : "market";
        filter.Page = Math.Clamp(filter.Page,1,100000);
        filter.Search = MarketSearch.Clean(filter.Search);
        filter.Seller = mode == "market" ? MarketSearch.Clean(filter.Seller) : "";
        filter.State = mode switch
        {
            "bids" => filter.State is "outbid" or "won" or "lost" ? filter.State : "leading",
            "sales" => filter.State is "sold" or "unsold" or "cancelled" ? filter.State : "",
            "history" => filter.State is "sales" or "purchases" ? filter.State : "",
            _ => ""
        };
        var userId = UserId;
        var now = DateTime.UtcNow;
        var query = context.MarketAuctions.AsNoTracking().AsQueryable();
        if (mode == "history")
        {
            query = query.Where(x => x.Status == AuctionStatus.Sold && (x.SellerId == userId || x.HighestBidderId == userId));
            if (filter.State == "sales") query = query.Where(x => x.SellerId == userId);
            if (filter.State == "purchases") query = query.Where(x => x.HighestBidderId == userId);
        }
        else if (mode == "sales")
        {
            var status = filter.State switch { "sold" => AuctionStatus.Sold, "unsold" => AuctionStatus.Unsold,
                "cancelled" => AuctionStatus.Cancelled, _ => AuctionStatus.Active };
            query = query.Where(x => x.SellerId == userId && x.Status == status);
        }
        else if (mode == "bids")
        {
            query = query.Where(x => x.Bids.Any(b => b.BidderId == userId));
            query = filter.State switch
            {
                "outbid" => query.Where(x => x.Status == AuctionStatus.Active && x.HighestBidderId != userId),
                "won" => query.Where(x => x.Status == AuctionStatus.Sold && x.HighestBidderId == userId),
                "lost" => query.Where(x => x.Status == AuctionStatus.Sold && x.HighestBidderId != userId),
                _ => query.Where(x => x.Status == AuctionStatus.Active && x.HighestBidderId == userId)
            };
        }
        else
        {
            query = query.Where(x => x.Status == AuctionStatus.Active && x.EndsAt > now);
            if (filter.Set != null) query = query.Where(x => x.Card.CardSetId == filter.Set);
            if (filter.Rarity != null) query = query.Where(x => x.Card.Rarity == filter.Rarity);
            if (filter.Type != null) query = query.Where(x => (x.Card.BaseCard != null ? x.Card.BaseCard.Type : x.Card.Type) == filter.Type);
            if (filter.Art != null) query = query.Where(x => x.Card.ArtType == filter.Art);
            if (filter.Min != null) query = query.Where(x => x.CurrentPrice >= filter.Min);
            if (filter.Max != null) query = query.Where(x => x.CurrentPrice <= filter.Max);
            if (filter.NoBids) query = query.Where(x => x.HighestBidderId == null);
            filter.Ending = filter.Ending is "1h" or "24h" ? filter.Ending : "";
            if (filter.Ending.Length > 0) { var limit = now.AddHours(filter.Ending == "1h" ? 1 : 24); query = query.Where(x => x.EndsAt <= limit); }
            if (filter.Seller.Length > 0) { var seller = filter.Seller.ToLower(); query = query.Where(x => x.Seller.UserName!.ToLower().Contains(seller)); }
        }
        query = MarketSearch.Apply(query, filter.Search);
        var total = await query.CountAsync();
        filter.Page = Math.Min(filter.Page, Math.Max(1, (total + MarketIndexViewModel.PageSize - 1) / MarketIndexViewModel.PageSize));

        filter.Sort = filter.Sort is "new" or "price_asc" or "price_desc" or "bids" or "rarity" or "name" ? filter.Sort : "";
        var ordered = filter.Sort switch
        {
            "new" => query.OrderByDescending(x => x.CreatedAt),
            "price_asc" => query.OrderBy(x => x.CurrentPrice),
            "price_desc" => query.OrderByDescending(x => x.CurrentPrice),
            "bids" => query.OrderByDescending(x => x.Bids.Count),
            "rarity" => query.OrderByDescending(x => x.Card.Rarity),
            "name" => query.OrderBy(x => x.Card.Name),
            // Par défaut : fin la plus proche pour les ventes ouvertes, clôture la plus récente pour les terminées.
            _ => mode == "history" || (mode == "sales" && filter.State.Length > 0) || filter.State is "won" or "lost"
                ? query.OrderByDescending(x => x.ClosedAt) : query.OrderBy(x => x.EndsAt)
        };
        var rows = await ordered.ThenBy(x => x.Id).Include(x => x.Seller).Include(x => x.HighestBidder)
            .Skip((filter.Page-1)*MarketIndexViewModel.PageSize).Take(MarketIndexViewModel.PageSize)
            .Select(x => new { Auction=x, Count=x.Bids.Count, Mine=x.Bids.Any(b => b.BidderId == userId) }).ToListAsync();
        var cards = (await presentation.GetAsync(rows.Select(x => x.Auction.CardId))).ToDictionary(x => x.Id);
        var model = new MarketIndexViewModel
        {
            Mode=mode, Query=filter, Total=total, Header=await HeaderAsync(mode),
            Listings=rows.Select(x => new MarketListingViewModel { Auction=x.Auction, Card=cards[x.Auction.CardId],
                IsSeller=x.Auction.SellerId == userId, IsHighestBidder=x.Auction.HighestBidderId == userId, HasBid=x.Mine, BidCount=x.Count }).ToList(),
            Sets=mode != "market" ? new() : (await context.CardSets.AsNoTracking()
                .Where(s => context.MarketAuctions.Any(a => a.Status == AuctionStatus.Active && a.Card.CardSetId == s.Id))
                .OrderBy(s => s.Code).Select(s => new { s.Id, s.Code, s.Name }).ToListAsync()).Select(s => (s.Id, s.Code, s.Name)).ToList(),
            // shortcut: 300 noms au plus dans la liste de suggestions, passer à une route de suggestions au-delà.
            Suggestions=mode != "market" ? new() : await context.MarketAuctions.AsNoTracking()
                .Where(x => x.Status == AuctionStatus.Active && x.EndsAt > now).Select(x => x.Card.Name).Distinct().OrderBy(x => x).Take(300).ToListAsync()
        };
        return model;
    }

    // Uniquement des chiffres réels : enchères ouvertes, solde, montants réellement débités pour les mises en tête.
    private async Task<MarketHeaderViewModel> HeaderAsync(string active)
    {
        var userId = UserId;
        var now = DateTime.UtcNow;
        var leading = await context.MarketAuctions.Where(x => x.Status == AuctionStatus.Active && x.HighestBidderId == userId)
            .GroupBy(x => 1).Select(g => new { Count = g.Count(), Sum = g.Sum(x => x.CurrentPrice) }).SingleOrDefaultAsync();
        return new MarketHeaderViewModel
        {
            Active=active, Leading=leading?.Count ?? 0, Reserved=leading?.Sum ?? 0,
            Available=await context.Users.Where(x => x.Id == userId).Select(x => x.CardBalance).SingleAsync(),
            ActiveSales=await context.MarketAuctions.CountAsync(x => x.SellerId == userId && x.Status == AuctionStatus.Active),
            OpenAuctions=await context.MarketAuctions.CountAsync(x => x.Status == AuctionStatus.Active && x.EndsAt > now)
        };
    }

    [HttpGet("Auction/{id:guid}")]
    public async Task<IActionResult> Auction(Guid id)
    {
        var model = await DetailAsync(id);
        return model == null ? NotFound() : View(model);
    }
    [HttpGet("Auction/{id:guid}/State")]
    public async Task<IActionResult> State(Guid id)
    {
        var model = await DetailAsync(id);
        return model == null ? NotFound() : PartialView("_AuctionState",model);
    }
    [HttpGet("PriceHistory/{cardId:int}")]
    public async Task<IActionResult> PriceHistory(int cardId, int days = 90) => PartialView("~/Views/Shared/_MarketPrice.cshtml",
        await new MarketPriceService(context).GetAsync(cardId, days));
    private async Task<MarketDetailViewModel?> DetailAsync(Guid id)
    {
        var auction = await context.MarketAuctions.AsNoTracking().Include(x => x.Seller).Include(x => x.HighestBidder).FirstOrDefaultAsync(x => x.Id == id);
        if (auction == null) return null;
        var card = (await presentation.GetAsync(new[] {auction.CardId})).Single();
        var userId = UserId;
        return new MarketDetailViewModel
        {
            Listing=new MarketListingViewModel { Auction=auction, Card=card, IsSeller=auction.SellerId == userId,
                IsHighestBidder=auction.HighestBidderId == userId, BidCount=await context.MarketBids.CountAsync(x => x.AuctionId == id),
                HasBid=await context.MarketBids.AnyAsync(x => x.AuctionId == id && x.BidderId == userId) },
            Bidders=await context.MarketBids.Where(x => x.AuctionId == id).Select(x => x.BidderId).Distinct().CountAsync(),
            CardSetName=await context.Cards.Where(x => x.Id == auction.CardId).Select(x => x.CardSet.Name).SingleAsync(),
            AvailableBalance=await context.Users.Where(x => x.Id == UserId).Select(x => x.CardBalance).SingleAsync(),
            MarketPrice=await new MarketPriceService(context).GetAsync(auction.CardId),
            Bids=await context.MarketBids.AsNoTracking().Where(x => x.AuctionId == id).Include(x => x.Bidder)
                .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).Take(30).ToListAsync()
        };
    }

    [HttpGet("Create")]
    public async Task<IActionResult> Create(string search = "", int page = 1, int? cardId = null) => View(await CreateModelAsync(new() { CardId = cardId ?? 0 },search,page));
    [HttpPost("Create")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Create(CreateAuctionInput input)
    {
        if (ModelState.IsValid)
        {
            try { return RedirectToAction(nameof(Auction), new { id=input.DurationMinutes.HasValue
                ? await market.CreateForMinutesAsync(UserId,input.CardId,input.StartingPrice,input.DurationMinutes.Value)
                : await market.CreateAsync(UserId,input.CardId,input.StartingPrice,input.DurationHours) }); }
            catch (MarketRuleException ex) { ModelState.AddModelError("", ex.Message); }
        }
        return View(await CreateModelAsync(input,"",1));
    }
    private async Task<CreateAuctionViewModel> CreateModelAsync(CreateAuctionInput input, string search, int page)
    {
        page=Math.Clamp(page,1,100000); search=(search ?? "").Trim();
        if (search.Length > 100) search=search[..100];
        var query=context.UserCardCollections.AsNoTracking().Where(x => x.UserId == UserId && x.Quantity > 0);
        if (search.Length > 0) { var text=MarketSearch.Fold(search); query=query.Where(x => MarketSearch.Translate(x.Card.Name.ToLower(),MarketSearch.Accented,MarketSearch.Plain).Contains(text)); }
        var owned=await query.OrderByDescending(x => x.CardId == input.CardId).ThenBy(x => x.Card.Name).ThenBy(x => x.CardId).Skip((page-1)*40).Take(41)
            .Select(x => new {x.CardId,x.Quantity}).ToListAsync();
        var cards=(await presentation.GetAsync(owned.Take(40).Select(x => x.CardId))).ToDictionary(x => x.Id);
        return new CreateAuctionViewModel { Input=input, Search=search, Page=page, HasNext=owned.Count>40,
            Header=await HeaderAsync("create"),
            Cards=owned.Take(40).Select(x => (cards[x.CardId],x.Quantity)).ToList() };
    }

    [HttpPost("Auction/{id:guid}/Bid")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Bid(Guid id, [FromBody] MarketBidInput input)
    {
        if (!ModelState.IsValid) return BadRequest(new {message="Montant invalide."});
        try { await market.BidAsync(id,UserId,input.Amount); return Ok(new {message="Votre enchère est enregistrée. Son montant est réservé jusqu’à la fin de la vente ou une surenchère."}); }
        catch (MarketRuleException ex) { return BadRequest(new {message=ex.Message}); }
    }
    [HttpPost("Auction/{id:guid}/Cancel")]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Cancel(Guid id)
    {
        try { await market.CancelAsync(id,UserId); return Ok(new {message="Vente annulée. La carte est revenue dans votre inventaire."}); }
        catch (MarketRuleException ex) { return BadRequest(new {message=ex.Message}); }
    }
}
