using web_tcg.Models.Card;

namespace web_tcg.Models.Inventory
{
    /// <summary>
    /// ViewModel de la page d'inventaire.
    /// </summary>
    public class InventoryViewModel
    {
        public List<InventoryCardViewModel> Items { get; set; } = new();

        /// <summary>
        /// Nombre total de cartes possédées, doublons compris.
        /// </summary>
        public int TotalCards { get; set; }

        /// <summary>
        /// Nombre de cartes différentes possédées.
        /// </summary>
        public int UniqueCards { get; set; }
        public int Page { get; set; } = 1;
        public int TotalPages { get; set; } = 1;

        public string? SearchQuery { get; set; }

        public string CurrentSort { get; set; } = "name";
        public web_tcg.Data.Enums.CardType? Type { get; set; }
        public web_tcg.Data.Enums.CardRarity? Rarity { get; set; }
        public bool Duplicates { get; set; }

        /// <summary>Totaux de toute la collection, indépendamment des filtres.</summary>
        public int CollectionUnique { get; set; }
        public int CollectionTotal { get; set; }
    }

    /// <summary>
    /// Représente une carte affichée dans l'inventaire.
    /// </summary>
    public class InventoryCardViewModel
    {
        /// <summary>
        /// Identifiant de l'entrée dans UserCardCollection.
        /// </summary>
        public int Id { get; set; }

        /// <summary>
        /// Nombre d'exemplaires possédés.
        /// Cette valeur est uniquement affichée dans la vue.
        /// </summary>
        public int Quantity { get; set; }

        public DateTime AcquiredDate { get; set; }

        /// <summary>
        /// Modèle utilisé directement par le ViewComponent Card.
        /// </summary>
        public CardViewModel Card { get; set; } = null!;
    }
}
