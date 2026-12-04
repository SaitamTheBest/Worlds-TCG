using web_tcg.Models.Home;

public static class HemicycleChecks
{
    public static void Run(Action<bool, string> check)
    {
        check(new[] { 0, 1, 2, 5, 37, 120, 300 }.All(n => Hemicycle.Seats(n).Count == n) && Hemicycle.Seats(5000).Count == Hemicycle.MaxSeats,
            "hémicycle : un siège par carte jusqu'au plafond");
        check(Hemicycle.Seats(120).All(s => s.X - s.Radius >= 0 && s.X + s.Radius <= 200 && s.Y - s.Radius >= 0 && s.Y + s.Radius <= 104 && s.Radius > 0),
            "hémicycle : tous les sièges restent dans le dessin");
        check(Hemicycle.Lit(120, 0, 500) == 0 && Hemicycle.Lit(120, 1, 5000) == 1 && Hemicycle.Lit(120, 499, 500) == 119
            && Hemicycle.Lit(120, 500, 500) == 120 && Hemicycle.Lit(0, 3, 3) == 0,
            "hémicycle : sièges allumés fidèles à la progression, complet seulement à 100 %");
    }
}
