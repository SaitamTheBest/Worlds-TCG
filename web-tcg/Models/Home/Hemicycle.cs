namespace web_tcg.Models.Home;

public readonly record struct Seat(double X, double Y, double Radius);

/// <summary>Disposition en hémicycle de la collection : un siège par carte (regroupées au-delà du plafond).</summary>
public static class Hemicycle
{
    public const int MaxSeats = 300;

    /// <summary>
    /// Sièges dans l'ordre de remplissage : rangées intérieures d'abord, puis du centre vers les bords.
    /// Aucun côté n'est favorisé (neutralité politique). Repère SVG "0 0 200 104".
    /// </summary>
    public static IReadOnlyList<Seat> Seats(int count)
    {
        count = Math.Clamp(count, 0, MaxSeats);
        if (count == 0) return [];
        var rows = Math.Min(count, Math.Clamp((int)Math.Round(Math.Sqrt(count) / 2) + 1, 3, 8));
        var radii = Enumerable.Range(0, rows).Select(i => rows == 1 ? 96d : 44 + 52d * i / (rows - 1)).ToArray();
        var perRow = radii.Select(r => (int)(count * r / radii.Sum())).ToArray();
        for (var i = rows - 1; perRow.Sum() < count; i = i == 0 ? rows - 1 : i - 1) perRow[i]++;

        var spacing = Enumerable.Range(0, rows).Min(i => Math.PI * radii[i] / Math.Max(1, perRow[i]));
        var size = Math.Round(Math.Min(4, Math.Min(spacing, rows > 1 ? 52d / (rows - 1) : spacing) * .38), 2);
        return Enumerable.Range(0, rows).SelectMany(row => Enumerable.Range(0, perRow[row])
                .Select(seat => Math.PI * (seat + .5) / perRow[row])
                .OrderBy(angle => Math.Abs(angle - Math.PI / 2))
                .Select(angle => new Seat(
                    Math.Round(100 + radii[row] * Math.Cos(angle), 2),
                    Math.Round(100 - radii[row] * Math.Sin(angle), 2),
                    size)))
            .ToList();
    }

    /// <summary>Sièges allumés : au moins un dès la première carte, tous seulement collection complète.</summary>
    public static int Lit(int seats, int owned, int total) =>
        seats == 0 || owned <= 0 || total <= 0 ? 0
        : owned >= total ? seats
        : Math.Clamp((int)((long)owned * seats / total), 1, Math.Max(1, seats - 1));
}
