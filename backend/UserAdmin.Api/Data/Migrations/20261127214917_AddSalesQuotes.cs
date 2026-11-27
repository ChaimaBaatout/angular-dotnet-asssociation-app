using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace UserAdmin.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSalesQuotes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "Orders",
                type: "nvarchar(10)",
                maxLength: 10,
                nullable: false,
                // Every sale saved before quotes existed is an order.
                defaultValue: "Order");

            migrationBuilder.AddColumn<int>(
                name: "QuoteId",
                table: "Orders",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "StockOut",
                table: "Orders",
                type: "bit",
                nullable: false,
                // Orders saved before delivery notes took stock already took theirs.
                defaultValue: true);

            migrationBuilder.CreateIndex(
                name: "IX_Orders_Kind",
                table: "Orders",
                column: "Kind");

            migrationBuilder.CreateIndex(
                name: "IX_Orders_QuoteId",
                table: "Orders",
                column: "QuoteId",
                unique: true,
                filter: "[QuoteId] IS NOT NULL");

            migrationBuilder.AddForeignKey(
                name: "FK_Orders_Orders_QuoteId",
                table: "Orders",
                column: "QuoteId",
                principalTable: "Orders",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Orders_Orders_QuoteId",
                table: "Orders");

            migrationBuilder.DropIndex(
                name: "IX_Orders_Kind",
                table: "Orders");

            migrationBuilder.DropIndex(
                name: "IX_Orders_QuoteId",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "QuoteId",
                table: "Orders");

            migrationBuilder.DropColumn(
                name: "StockOut",
                table: "Orders");
        }
    }
}
