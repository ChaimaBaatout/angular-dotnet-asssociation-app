using System.Security.Claims;

namespace UserAdmin.Api.Auth;

public record PermissionInfo(string Code, string Group, string Label);

/// <summary>The permission catalog. Add new feature permissions here; they become policies and appear in the profile editor.</summary>
public static class Permissions
{
    public const string UsersRead = "users.read";
    public const string UsersWrite = "users.write";
    public const string ProfilesRead = "profiles.read";
    public const string ProfilesWrite = "profiles.write";
    public const string ArticlesRead = "articles.read";
    public const string ArticlesWrite = "articles.write";
    public const string SuppliersRead = "suppliers.read";
    public const string SuppliersWrite = "suppliers.write";
    public const string CustomersRead = "customers.read";
    public const string CustomersWrite = "customers.write";
    public const string OrdersRead = "orders.read";
    public const string OrdersWrite = "orders.write";
    public const string PurchasesRead = "purchases.read";
    public const string PurchasesWrite = "purchases.write";
    public const string InventoryRead = "inventory.read";
    public const string InventoryWrite = "inventory.write";
    public const string SupplyDashboard = "dashboard.supply";
    public const string DeliveriesRead = "deliveries.read";
    public const string DeliveriesWrite = "deliveries.write";
    public const string InvoicesRead = "invoices.read";
    public const string InvoicesWrite = "invoices.write";

    /// <summary>Policies held through any one of several permissions, for lookups that more than one page needs.</summary>
    public static class Any
    {
        /// <summary>Picking articles for an order or a purchase.</summary>
        public const string PickArticles = "any:pick-articles";

        /// <summary>Choosing a supplier for an article, or filtering purchases or the supply dashboard by supplier.</summary>
        public const string PickSuppliers = "any:pick-suppliers";

        /// <summary>Choosing a customer for an order, or filtering or creating invoices by customer.</summary>
        public const string PickCustomers = "any:pick-customers";

        /// <summary>Reading the seller's details printed on orders, delivery notes and invoices.</summary>
        public const string PrintDocuments = "any:print-documents";

        public static readonly IReadOnlyDictionary<string, string[]> Policies = new Dictionary<string, string[]>
        {
            [PickArticles] = [OrdersWrite, PurchasesWrite],
            [PickSuppliers] = [ArticlesRead, PurchasesRead, SupplyDashboard],
            [PickCustomers] = [OrdersRead, InvoicesRead],
            [PrintDocuments] = [OrdersRead, DeliveriesRead, InvoicesRead],
        };
    }

    public static readonly IReadOnlyList<PermissionInfo> Catalog =
    [
        new(UsersRead, "Users", "View users"),
        new(UsersWrite, "Users", "Create, edit and delete users"),
        new(ProfilesRead, "Profiles", "View profiles"),
        new(ProfilesWrite, "Profiles", "Create, edit and delete profiles"),
        new(ArticlesRead, "Articles", "View articles and stock"),
        new(ArticlesWrite, "Articles", "Create, edit and delete articles"),
        new(SuppliersRead, "Suppliers", "View suppliers"),
        new(SuppliersWrite, "Suppliers", "Create, edit and delete suppliers"),
        new(CustomersRead, "Customers", "View customers"),
        new(CustomersWrite, "Customers", "Create, edit and delete customers"),
        new(OrdersRead, "Orders", "View and print orders"),
        new(OrdersWrite, "Orders", "Create, edit and delete orders and record payments"),
        new(PurchasesRead, "Purchases", "View purchases"),
        new(PurchasesWrite, "Purchases", "Create, edit and delete purchases and record payments"),
        new(InventoryRead, "Inventory", "View inventories"),
        new(InventoryWrite, "Inventory", "Count stock, validate and delete inventories"),
        new(DeliveriesRead, "Delivery notes", "View and print delivery notes"),
        new(DeliveriesWrite, "Delivery notes", "Create, edit and delete delivery notes"),
        new(InvoicesRead, "Invoices", "View and print invoices and return invoices"),
        new(InvoicesWrite, "Invoices", "Create and delete invoices and return invoices, and record their payments"),
        new(SupplyDashboard, "Dashboards", "View the supply dashboard, with costs and sales"),
    ];

    public static readonly IReadOnlySet<string> All = Catalog.Select(p => p.Code).ToHashSet();
}

public static class AppClaims
{
    public const string Subject = "sub";
    public const string Stamp = "stamp";
    public const string Permission = "perm";
    public const string MustChangePassword = "must_change_password";

    public static int GetUserId(this ClaimsPrincipal principal) =>
        int.Parse(principal.FindFirstValue(Subject)!);

    public static IReadOnlySet<string> GetPermissions(this ClaimsPrincipal principal) =>
        principal.FindAll(Permission).Select(c => c.Value).ToHashSet();
}
