using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace web_tcg.Migrations
{
    /// <inheritdoc />
    public partial class SecurityHardening : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_BoosterOpenings_UserId",
                table: "BoosterOpenings");

            migrationBuilder.AddColumn<Guid>(
                name: "RequestId",
                table: "BoosterOpenings",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_BoosterOpenings_UserId_RequestId",
                table: "BoosterOpenings",
                columns: new[] { "UserId", "RequestId" },
                unique: true);

            // NOT VALID : les nouvelles écritures sont contrôlées sans bloquer le démarrage
            // sur une ancienne ligne incohérente (voir docs/security/deployment.md).
            migrationBuilder.Sql("""
                ALTER TABLE "AspNetUsers" ADD CONSTRAINT "CK_User_NonNegativeBalances"
                    CHECK ("Balance" >= 0 AND "CardBalance" >= 0) NOT VALID;
                ALTER TABLE "UserCardCollections" ADD CONSTRAINT "CK_Collection_NonNegativeQuantity"
                    CHECK ("Quantity" >= 0) NOT VALID;
                """);

            // Journal de toute variation de monnaie, y compris faite hors de l'application.
            migrationBuilder.Sql("""
                CREATE TABLE "BalanceAudit" (
                    "Id" bigserial PRIMARY KEY,
                    "At" timestamptz NOT NULL DEFAULT now(),
                    "Transaction" bigint NOT NULL DEFAULT txid_current(),
                    "DbUser" text NOT NULL DEFAULT current_user,
                    "UserId" text NOT NULL,
                    "OldBalance" numeric NOT NULL, "NewBalance" numeric NOT NULL,
                    "OldCardBalance" numeric NOT NULL, "NewCardBalance" numeric NOT NULL
                );
                CREATE INDEX "IX_BalanceAudit_UserId_At" ON "BalanceAudit" ("UserId", "At");
                CREATE FUNCTION audit_balance() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    INSERT INTO "BalanceAudit" ("UserId", "OldBalance", "NewBalance", "OldCardBalance", "NewCardBalance")
                    VALUES (NEW."Id", OLD."Balance", NEW."Balance", OLD."CardBalance", NEW."CardBalance");
                    RETURN NEW;
                END $$;
                CREATE TRIGGER balance_audit AFTER UPDATE OF "Balance", "CardBalance" ON "AspNetUsers"
                    FOR EACH ROW WHEN (OLD."Balance" IS DISTINCT FROM NEW."Balance"
                        OR OLD."CardBalance" IS DISTINCT FROM NEW."CardBalance")
                    EXECUTE FUNCTION audit_balance();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP TRIGGER balance_audit ON "AspNetUsers";
                DROP FUNCTION audit_balance();
                DROP TABLE "BalanceAudit";
                ALTER TABLE "AspNetUsers" DROP CONSTRAINT "CK_User_NonNegativeBalances";
                ALTER TABLE "UserCardCollections" DROP CONSTRAINT "CK_Collection_NonNegativeQuantity";
                """);

            migrationBuilder.DropIndex(
                name: "IX_BoosterOpenings_UserId_RequestId",
                table: "BoosterOpenings");

            migrationBuilder.DropColumn(
                name: "RequestId",
                table: "BoosterOpenings");

            migrationBuilder.CreateIndex(
                name: "IX_BoosterOpenings_UserId",
                table: "BoosterOpenings",
                column: "UserId");
        }
    }
}
