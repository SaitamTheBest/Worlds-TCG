using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using web_tcg.Data.Entities;

namespace web_tcg.Services;

/// <summary>Recherche insensible à la casse et aux accents, traduite en SQL par translate() sans extension PostgreSQL.</summary>
public static partial class MarketSearch
{
    public const string Accented = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿ’";
    public const string Plain = "aaaaaaceeeeiiiinooooouuuuyy'";

    [DbFunction("translate", IsBuiltIn = true)]
    public static string Translate(string value, string from, string to) => throw new NotSupportedException();

    /// <summary>Même transformation côté .NET, caractère pour caractère (les positions restent valables pour le surlignage).</summary>
    public static string Fold(string value) => string.Create(value.Length, value, static (span, source) =>
    {
        for (var i = 0; i < source.Length; i++)
        {
            var c = char.ToLowerInvariant(source[i]);
            var index = Accented.IndexOf(c);
            span[i] = index < 0 ? c : Plain[index];
        }
    });

    public static string Clean(string? value)
    {
        value = Spaces().Replace(value ?? "", " ").Trim();
        return value.Length > 100 ? value[..100] : value;
    }

    /// <summary>« P01-12 », « P01-12-1 » ou un numéro seul.</summary>
    public static (string? Set, int? Number, int? Variant) ParseCode(string search)
    {
        var match = Code().Match(search);
        if (!match.Success) return default;
        int? Read(string name) => int.TryParse(match.Groups[name].Value, out var value) ? value : null;
        var set = match.Groups["set"].Value;
        return (set.Length > 0 ? set.ToLowerInvariant() : null, Read("number"), Read("variant"));
    }

    public static IQueryable<MarketAuction> Apply(IQueryable<MarketAuction> query, string search)
    {
        if (search.Length == 0) return query;
        var text = Fold(search);
        var (set, number, variant) = ParseCode(search);
        return query.Where(x =>
            Translate(x.Card.Name.ToLower(), Accented, Plain).Contains(text)
            || Translate(x.Card.CardSet.Name.ToLower(), Accented, Plain).Contains(text)
            || x.Card.CardSet.Code.ToLower() == text
            || (number != null && x.Card.CollectionNumber == number
                && (set == null || x.Card.CardSet.Code.ToLower() == set)
                && (variant == null || x.Card.VariantNumber == variant)));
    }

    [GeneratedRegex(@"\s+")] private static partial Regex Spaces();
    [GeneratedRegex(@"^(?:(?<set>[A-Za-z0-9]{2,10})[- ])?(?<number>\d{1,5})(?:-(?<variant>\d{1,3}))?$")] private static partial Regex Code();
}
