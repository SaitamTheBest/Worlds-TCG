using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data;
using web_tcg.Data.Entities;
using web_tcg.Data.Enums;
using web_tcg.Hubs;

namespace web_tcg.Services;

public sealed class MarketRuleException(string message) : Exception(message);

public sealed class MarketService(ApplicationDbContext context, IHubContext<MarketHub> hub,
    CardBalanceRealtimeService balances, ILogger<MarketService> logger, NotificationService notifications)
{
    public const int MaxActiveSales = 10;
    public const decimal MaxPrice = 999999999m;

    public Task<Guid> CreateAsync(string userId, int cardId, decimal price, int hours)
    {
        if (hours is not (1 or 6 or 12 or 24 or 48)) throw new MarketRuleException("Durée de vente invalide.");
        return CreateForMinutesAsync(userId,cardId,price,hours * 60);
    }

    public static DateTime AuctionEnd(DateTime start, int minutes)
    {
        if (minutes is not (10 or 30 or 60 or 360 or 720 or 1440 or 2880))
            throw new MarketRuleException("Choisissez une durée de 10 min, 30 min, 1 h, 6 h, 12 h, 24 h ou 48 h.");
        return start.AddMinutes(minutes);
    }

    public async Task<Guid> CreateForMinutesAsync(string userId, int cardId, decimal price, int minutes)
    {
        if (price < 1 || price > MaxPrice || decimal.Truncate(price) != price)
            throw new MarketRuleException("Le prix doit être un entier compris entre 1 et 999 999 999.");
        var endsAt = AuctionEnd(DateTime.UtcNow,minutes);
        await using var transaction = await context.Database.BeginTransactionAsync();
        await CollectionTransactionLock.AcquireAsync(context);
        var seller = await context.Users.AsNoTracking().FirstOrDefaultAsync(x => x.Id == userId && !x.IsBot);
        if (seller == null) throw new MarketRuleException("Compte vendeur introuvable.");
        if (await context.MarketAuctions.CountAsync(x => x.SellerId == userId && x.Status == AuctionStatus.Active) >= MaxActiveSales)
            throw new MarketRuleException("Vous avez déjà 10 ventes en cours. Attendez leur clôture ou annulez une vente sans enchère.");
        var owned = await context.UserCardCollections.FirstOrDefaultAsync(x => x.UserId == userId && x.CardId == cardId && x.Quantity > 0);
        if (owned == null) throw new MarketRuleException("Vous ne possédez plus d’exemplaire disponible de cette carte.");
        owned.Quantity--;
        if (owned.Quantity == 0)
        {
            context.UserCardCollections.Remove(owned);
            await context.UserProfileShowcaseCards.Where(x => x.UserId == userId && x.CardId == cardId).ExecuteDeleteAsync();
        }
        var auction = new MarketAuction { SellerId=userId, CardId=cardId, StartingPrice=price, CurrentPrice=price, EndsAt=endsAt };
        context.MarketAuctions.Add(auction);
        await context.SaveChangesAsync();
        await transaction.CommitAsync();
        logger.LogInformation("Marché : vente {AuctionId} créée par {UserId}, carte {CardId}, départ {Price}", auction.Id, seller.Id, auction.CardId, auction.StartingPrice);
        await PublishAsync(auction.Id);
        return auction.Id;
    }

    public async Task BidAsync(Guid id, string userId, decimal amount)
    {
        if (amount < 1 || amount > MaxPrice || decimal.Truncate(amount) != amount)
            throw new MarketRuleException("Le montant doit être un entier compris entre 1 et 999 999 999.");
        await using var transaction = await context.Database.BeginTransactionAsync();
        await CollectionTransactionLock.AcquireAsync(context);
        var auction = await context.MarketAuctions.Include(x => x.Card).ThenInclude(x => x.CardSet).FirstOrDefaultAsync(x => x.Id == id);
        if (auction == null) throw new MarketRuleException("Cette vente est introuvable.");
        if (auction.Status != AuctionStatus.Active || auction.EndsAt <= DateTime.UtcNow)
            throw new MarketRuleException("Cette enchère est terminée.");
        if (auction.SellerId == userId) throw new MarketRuleException("Vous ne pouvez pas enchérir sur votre propre vente.");
        var minimum = auction.HighestBidderId == null ? auction.StartingPrice : auction.CurrentPrice + 1;
        if (amount < minimum) throw new MarketRuleException($"Une autre enchère vous précède. Le montant minimum est maintenant de {minimum:0.##} ¤.");
        var previousBidder = auction.HighestBidderId;
        var previousAmount = auction.CurrentPrice;
        var debit = previousBidder == userId ? amount - auction.CurrentPrice : amount;
        var debited = await context.Users.Where(x => x.Id == userId && !x.IsBot && x.CardBalance >= debit)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.CardBalance, x => x.CardBalance - debit));
        if (debited != 1) throw new MarketRuleException("Votre solde marché disponible ne suffit pas pour cette enchère.");
        if (previousBidder != null && previousBidder != userId)
            await context.Users.Where(x => x.Id == previousBidder).ExecuteUpdateAsync(s => s.SetProperty(x => x.CardBalance, x => x.CardBalance + auction.CurrentPrice));
        auction.HighestBidderId = userId;
        auction.CurrentPrice = amount;
        context.MarketBids.Add(new MarketBid { AuctionId=id, BidderId=userId, Amount=amount });
        Notification? outbid = null;
        if (previousBidder != null && previousBidder != userId)
            outbid = notifications.AddPending(previousBidder, "Votre enchère a été dépassée",
                $"Une autre personne a surenchéri sur {CardLabel(auction)}. Votre mise de {previousAmount:0.##} ¤ a été remboursée. Nouvelle enchère : {amount:0.##} ¤.",
                NotificationType.Warning, $"/Market/Auction/{id}");
        await context.SaveChangesAsync();
        await transaction.CommitAsync();
        logger.LogInformation("Marché : mise {Amount} sur {AuctionId} par {UserId}, débit {Debit}", auction.CurrentPrice, auction.Id, auction.HighestBidderId, debit);
        if (outbid != null) await PublishNotificationsAsync(new[] { outbid });
        await PublishAsync(id, previousBidder, userId);
    }

    public async Task CancelAsync(Guid id, string userId)
    {
        await using var transaction = await context.Database.BeginTransactionAsync();
        await CollectionTransactionLock.AcquireAsync(context);
        var auction = await context.MarketAuctions.FirstOrDefaultAsync(x => x.Id == id && x.SellerId == userId);
        if (auction == null) throw new MarketRuleException("Cette vente ne vous appartient pas.");
        if (auction.Status != AuctionStatus.Active || auction.EndsAt <= DateTime.UtcNow || auction.HighestBidderId != null)
            throw new MarketRuleException("Seule une vente en cours sans enchère peut être annulée.");
        await ReturnCardAsync(auction.SellerId, auction.CardId);
        auction.Status = AuctionStatus.Cancelled;
        auction.ClosedAt = DateTime.UtcNow;
        await context.SaveChangesAsync();
        await transaction.CommitAsync();
        logger.LogInformation("Marché : vente {AuctionId} annulée par {UserId}", auction.Id, auction.SellerId);
        await PublishAsync(id);
    }

    public async Task CloseExpiredAsync(CancellationToken cancellationToken = default)
    {
        var now = DateTime.UtcNow;
        var ids = await context.MarketAuctions.AsNoTracking().Where(x => x.Status == AuctionStatus.Active && x.EndsAt <= now)
            .OrderBy(x => x.EndsAt).Select(x => x.Id).Take(100).ToListAsync(cancellationToken);
        foreach (var id in ids)
        {
            context.ChangeTracker.Clear();
            await using var transaction = await context.Database.BeginTransactionAsync(cancellationToken);
            await CollectionTransactionLock.AcquireAsync(context, cancellationToken);
            var auction = await context.MarketAuctions.Include(x => x.Card).ThenInclude(x => x.CardSet).FirstAsync(x => x.Id == id, cancellationToken);
            if (auction.Status != AuctionStatus.Active || auction.EndsAt > DateTime.UtcNow) continue;
            var pending = new List<Notification>();
            if (auction.HighestBidderId != null)
            {
                await ReturnCardAsync(auction.HighestBidderId, auction.CardId);
                await context.Users.Where(x => x.Id == auction.SellerId)
                    .ExecuteUpdateAsync(s => s.SetProperty(x => x.CardBalance, x => x.CardBalance + auction.CurrentPrice), cancellationToken);
                auction.Status = AuctionStatus.Sold;
                pending.Add(notifications.AddPending(auction.SellerId, "Carte vendue",
                    $"Vous avez vendu {CardLabel(auction)} pour {auction.CurrentPrice:0.##} ¤. Le montant a été ajouté à votre solde marché.",
                    NotificationType.Success, $"/Market/Auction/{id}"));
                pending.Add(notifications.AddPending(auction.HighestBidderId, "Carte achetée",
                    $"Vous avez remporté {CardLabel(auction)} pour {auction.CurrentPrice:0.##} ¤. La carte a été ajoutée à votre collection.",
                    NotificationType.Success, $"/Market/Auction/{id}"));
                var losers = await context.MarketBids.Where(x => x.AuctionId == id && x.BidderId != auction.HighestBidderId)
                    .Select(x => x.BidderId).Distinct().ToListAsync(cancellationToken);
                foreach (var loser in losers)
                    pending.Add(notifications.AddPending(loser, "Enchère perdue",
                        $"L'enchère pour {CardLabel(auction)} est terminée. Un autre joueur a remporté la carte pour {auction.CurrentPrice:0.##} ¤. Votre mise a déjà été remboursée lors de la surenchère.",
                        NotificationType.Info, $"/Market/Auction/{id}"));
            }
            else
            {
                await ReturnCardAsync(auction.SellerId, auction.CardId);
                auction.Status = AuctionStatus.Unsold;
                pending.Add(notifications.AddPending(auction.SellerId, "Vente terminée sans enchère",
                    $"Personne n'a enchéri sur {CardLabel(auction)}. La carte est revenue dans votre collection.",
                    NotificationType.Info, $"/Market/Auction/{id}"));
            }
            auction.ClosedAt = DateTime.UtcNow;
            await context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            logger.LogInformation("Marché : vente {AuctionId} clôturée ({Status}) à {Price}", auction.Id, auction.Status, auction.CurrentPrice);
            await PublishNotificationsAsync(pending);
            await PublishAsync(id, auction.SellerId, auction.HighestBidderId);
        }
    }

    private async Task ReturnCardAsync(string userId, int cardId)
    {
        var owned = await context.UserCardCollections.FirstOrDefaultAsync(x => x.UserId == userId && x.CardId == cardId);
        if (owned == null) context.UserCardCollections.Add(new UserCardCollection { UserId=userId, CardId=cardId, Quantity=1 });
        else owned.Quantity++;
    }

    private static string CardLabel(MarketAuction auction) =>
        $"{auction.Card.Name} ({auction.Card.CardSet.Code}-{auction.Card.CollectionNumber}" +
        (auction.Card.VariantNumber.HasValue ? $"-{auction.Card.VariantNumber}" : "") + ")";

    private async Task PublishNotificationsAsync(IEnumerable<Notification> pending)
    {
        foreach (var notification in pending)
        {
            try { await notifications.PublishAsync(notification); }
            catch (Exception ex) { logger.LogWarning(ex, "Notification marché {NotificationId} enregistrée, mais diffusion indisponible", notification.Id); }
        }
    }

    private async Task PublishAsync(Guid id, params string?[] userIds)
    {
        try
        {
            await hub.Clients.All.SendAsync("MarketChanged", new { auctionId=id });
            foreach (var userId in userIds.Where(x => x != null).Distinct())
            {
                var balance = await context.Users.AsNoTracking().Where(x => x.Id == userId).Select(x => x.CardBalance).SingleAsync();
                await balances.PublishAsync(userId!, balance);
            }
        }
        catch (Exception ex) { logger.LogWarning(ex, "Marché enregistré mais notification SignalR indisponible pour {AuctionId}", id); }
    }
}
