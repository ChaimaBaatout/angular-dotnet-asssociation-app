using System.Text.Json.Serialization;

namespace UserAdmin.Api.Domain;

public class User
{
    public int Id { get; set; }
    public required string Email { get; set; }
    public required string FirstName { get; set; }
    public required string LastName { get; set; }
    public string? PhoneNumber { get; set; }

    /// <summary>The language the app and the account's emails use, from <see cref="Localization.Languages"/>.</summary>
    public string Language { get; set; } = Localization.Languages.Default;

    public string PasswordHash { get; set; } = "";

    /// <summary>Changing this invalidates every access token already issued to the user.</summary>
    public Guid SecurityStamp { get; set; } = Guid.NewGuid();

    public bool IsActive { get; set; } = true;
    public bool MustChangePassword { get; set; }
    public int FailedLoginCount { get; set; }
    public DateTimeOffset? LockoutEnd { get; set; }
    public DateTimeOffset? LastLoginAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public int ProfileId { get; set; }
    public Profile Profile { get; set; } = null!;
    public List<RefreshToken> RefreshTokens { get; set; } = [];
}

/// <summary>An access profile: a named set of permissions assigned to users.</summary>
public class Profile
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public string? Description { get; set; }

    /// <summary>System profiles always hold every permission and cannot be edited or deleted.</summary>
    public bool IsSystem { get; set; }

    /// <summary>The profile given to people who sign up themselves. Cannot be deleted.</summary>
    public bool IsDefault { get; set; }

    public List<ProfilePermission> Permissions { get; set; } = [];
    public List<User> Users { get; set; } = [];
}

public class ProfilePermission
{
    public int ProfileId { get; set; }
    public required string Permission { get; set; }
}

public enum UserTokenPurpose
{
    /// <summary>Sent by email to choose a password, either after signing up or after forgetting it.</summary>
    SetPassword,

    /// <summary>The secret inside an account's sign-in QR code.</summary>
    QrLogin,
}

/// <summary>A secret that acts on behalf of a user. Only its hash is stored; each user has at most one per purpose.</summary>
public class UserToken
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public UserTokenPurpose Purpose { get; set; }
    public required string TokenHash { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public User User { get; set; } = null!;
}

public class RefreshToken
{
    public int Id { get; set; }
    public int UserId { get; set; }

    /// <summary>All tokens descended from one login share a family, so a replayed token can revoke them together.</summary>
    public Guid FamilyId { get; set; }

    public required string TokenHash { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? RotatedAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}

/// <summary>Details shared by suppliers and customers.</summary>
public abstract class BusinessContact
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public string? ContactName { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string? Address { get; set; }
    public string? City { get; set; }

    /// <summary>The tax identification number (matricule fiscal) printed on invoices.</summary>
    public string? TaxNumber { get; set; }

    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public class Supplier : BusinessContact
{
    public List<Article> Articles { get; set; } = [];
}

public class Customer : BusinessContact;

/// <summary>A spare part in the catalogue, with its stock on hand.</summary>
public class Article
{
    public int Id { get; set; }

    /// <summary>The part number used to order and find the article. Unique.</summary>
    public required string Reference { get; set; }

    public required string Name { get; set; }
    public string? Brand { get; set; }
    public string? Category { get; set; }

    /// <summary>Free text listing the vehicles the part fits, searched along with the name.</summary>
    public string? Compatibility { get; set; }

    public string? Description { get; set; }

    /// <summary>Where the part is kept, such as a shelf or bin.</summary>
    public string? Location { get; set; }

    public int? SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public decimal PurchasePrice { get; set; }
    public decimal SalePrice { get; set; }
    public int Quantity { get; set; }

    /// <summary>The article counts as low on stock once the quantity falls to this level.</summary>
    public int MinimumStock { get; set; }

    public bool IsActive { get; set; } = true;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    /// <summary>Photos in display order. The first is the main photo, shown in lists.</summary>
    public List<ArticleImage> Images { get; set; } = [];
}

/// <summary>
/// A photo of an article, with a small copy for lists. Stored in the database so it survives redeployments. Never
/// changes once saved, so it can be cached for good.
/// </summary>
public class ArticleImage
{
    public int Id { get; set; }
    public int ArticleId { get; set; }

    /// <summary>0 for the main photo, then 1, 2...</summary>
    public int Position { get; set; }

    public required string ContentType { get; set; }
    public required byte[] Data { get; set; }
    public required string ThumbnailContentType { get; set; }
    public required byte[] Thumbnail { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

[JsonConverter(typeof(JsonStringEnumConverter<PaymentStatus>))]
public enum PaymentStatus
{
    NotPaid,
    PartiallyPaid,
    Paid,
}

/// <summary>A sale is a quote (devis), which only prints, or an order, which can be delivered, invoiced and paid.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<SaleKind>))]
public enum SaleKind
{
    Order,
    Quote,
}

/// <summary>A document with a total and what has been paid of it: a sale to a customer or a purchase from a supplier.</summary>
public interface IPayable
{
    decimal Total { get; }
    PaymentStatus PaymentStatus { get; set; }
    decimal AmountPaid { get; set; }
}

/// <summary>
/// A sale: a quote (devis) or an order. A quote never touches stock or payment, and can be turned into an order. An
/// order's articles leave stock when its delivery note is made, and come back if the delivery note is deleted.
/// </summary>
public class Order : IPayable
{
    public int Id { get; set; }
    public SaleKind Kind { get; set; }

    /// <summary>
    /// Whether the lines' quantities are out of stock. Set by the delivery note. Orders saved before delivery notes
    /// took stock have it set without one, and then move stock themselves when changed or deleted.
    /// </summary>
    public bool StockOut { get; set; }

    /// <summary>For an order made from a quote, that quote. A quote turned into an order can no longer change.</summary>
    public int? QuoteId { get; set; }
    public DateOnly OrderDate { get; set; }

    /// <summary>Empty for a walk-in sale.</summary>
    public int? CustomerId { get; set; }

    public Customer? Customer { get; set; }
    public string? Notes { get; set; }

    /// <summary>The VAT rate when the order was created, such as 0.19, so a later change of rate leaves it as it was.</summary>
    public decimal VatRate { get; set; }

    /// <summary>Total before tax.</summary>
    public decimal Subtotal { get; set; }

    public decimal VatAmount { get; set; }

    /// <summary>Total including tax.</summary>
    public decimal Total { get; set; }

    public PaymentStatus PaymentStatus { get; set; }
    public decimal AmountPaid { get; set; }

    /// <summary>
    /// The invoice the order is billed on. From then on the invoice holds the payment, and the order can no longer
    /// change or be deleted.
    /// </summary>
    public int? InvoiceId { get; set; }

    public Invoice? Invoice { get; set; }

    /// <summary>While the order has a delivery note it can no longer change or be deleted.</summary>
    public DeliveryNote? DeliveryNote { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<OrderLine> Lines { get; set; } = [];
}

public class OrderLine
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public int ArticleId { get; set; }

    /// <summary>The article's reference and name when the order was saved, so it prints as it was sold.</summary>
    public required string Reference { get; set; }

    public required string Name { get; set; }
    public int Quantity { get; set; }

    /// <summary>Price before tax.</summary>
    public decimal UnitPrice { get; set; }
}

/// <summary>Goods bought from a supplier. Its lines add their quantities to stock until the purchase is changed or deleted.</summary>
public class Purchase : IPayable
{
    public int Id { get; set; }
    public DateOnly PurchaseDate { get; set; }
    public int SupplierId { get; set; }
    public Supplier Supplier { get; set; } = null!;

    /// <summary>The number on the supplier's invoice or delivery note, to find the purchase from their paperwork.</summary>
    public string? SupplierReference { get; set; }

    public string? Notes { get; set; }

    /// <summary>The VAT rate when the purchase was created, so a later change of rate leaves it as it was.</summary>
    public decimal VatRate { get; set; }

    /// <summary>Total before tax.</summary>
    public decimal Subtotal { get; set; }

    public decimal VatAmount { get; set; }

    /// <summary>Total including tax.</summary>
    public decimal Total { get; set; }

    /// <summary>What has been paid to the supplier.</summary>
    public PaymentStatus PaymentStatus { get; set; }

    public decimal AmountPaid { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<PurchaseLine> Lines { get; set; } = [];
}

public class PurchaseLine
{
    public int Id { get; set; }
    public int PurchaseId { get; set; }
    public Purchase Purchase { get; set; } = null!;
    public int ArticleId { get; set; }

    /// <summary>The article's reference and name when the purchase was saved.</summary>
    public required string Reference { get; set; }

    public required string Name { get; set; }
    public int Quantity { get; set; }

    /// <summary>Cost before tax. The latest purchase of an article sets the article's purchase price.</summary>
    public decimal UnitPrice { get; set; }
}

[JsonConverter(typeof(JsonStringEnumConverter<StockCountStatus>))]
public enum StockCountStatus
{
    InProgress,

    /// <summary>The counts have been applied to stock. Nothing can change after this.</summary>
    Validated,
}

/// <summary>
/// The yearly physical stock count. It lists the articles when it is started; people enter what they count, and
/// validating it corrects stock by each difference.
/// </summary>
public class StockCount
{
    public int Id { get; set; }

    /// <summary>One inventory per year.</summary>
    public int Year { get; set; }

    public StockCountStatus Status { get; set; }
    public string? Notes { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ValidatedAt { get; set; }

    /// <summary>The name of the person who validated it, kept as text so it survives the account.</summary>
    public string? ValidatedBy { get; set; }

    public List<StockCountLine> Lines { get; set; } = [];
}

public class StockCountLine
{
    public int Id { get; set; }
    public int StockCountId { get; set; }

    /// <summary>Empty once the article is deleted; the line keeps its reference and name.</summary>
    public int? ArticleId { get; set; }

    public required string Reference { get; set; }
    public required string Name { get; set; }
    public string? Category { get; set; }
    public string? Location { get; set; }

    /// <summary>
    /// Stock on record: when the inventory started, then again when the line is counted. Validating adds
    /// counted minus expected, so sales and purchases made after counting are kept.
    /// </summary>
    public int ExpectedQuantity { get; set; }

    /// <summary>Empty until counted. Uncounted lines leave stock as it is.</summary>
    public int? CountedQuantity { get; set; }

    /// <summary>The purchase price when the inventory started, to value the stock and the differences.</summary>
    public decimal UnitCost { get; set; }

    public DateTimeOffset? CountedAt { get; set; }
    public string? CountedBy { get; set; }
}

/// <summary>The delivery note (bon de livraison) of one order. It prints the order's lines.</summary>
public class DeliveryNote
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public DateOnly DeliveryDate { get; set; }

    /// <summary>Where the goods go, when it is not the customer's address.</summary>
    public string? DeliveryAddress { get; set; }

    public string? Notes { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

/// <summary>
/// An invoice (facture) billing one or more orders of the same customer. Payment is recorded on the invoice. Return
/// invoices lower what the customer owes.
/// </summary>
public class Invoice : IPayable
{
    public int Id { get; set; }
    public DateOnly InvoiceDate { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public string? Notes { get; set; }

    /// <summary>Total of the orders before tax.</summary>
    public decimal Subtotal { get; set; }

    public decimal VatAmount { get; set; }

    /// <summary>The stamp duty (timbre fiscal) when the invoice was created.</summary>
    public decimal StampDuty { get; set; }

    /// <summary>Total including tax and stamp duty, before returns.</summary>
    public decimal Total { get; set; }

    /// <summary>Total of the return invoices made against it.</summary>
    public decimal ReturnedTotal { get; set; }

    public PaymentStatus PaymentStatus { get; set; }

    /// <summary>Everything received, including what had been paid on the orders before they were invoiced.</summary>
    public decimal AmountPaid { get; set; }

    /// <summary>What had been paid on the orders before they were invoiced.</summary>
    public decimal CarriedPayment { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<Order> Orders { get; set; } = [];
    public List<CreditNote> CreditNotes { get; set; } = [];

    /// <summary>What the customer owes in all, once returns are taken off.</summary>
    decimal IPayable.Total => Total - ReturnedTotal;
}

/// <summary>A return invoice (facture de retour, avoir): articles brought back from an invoice, put back in stock.</summary>
public class CreditNote
{
    public int Id { get; set; }
    public DateOnly CreditNoteDate { get; set; }
    public int InvoiceId { get; set; }
    public Invoice Invoice { get; set; } = null!;
    public string? Reason { get; set; }
    public decimal Subtotal { get; set; }
    public decimal VatAmount { get; set; }
    public decimal Total { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<CreditNoteLine> Lines { get; set; } = [];
}

public class CreditNoteLine
{
    public int Id { get; set; }
    public int CreditNoteId { get; set; }

    /// <summary>The invoiced order line the articles come back from.</summary>
    public int OrderLineId { get; set; }

    public int ArticleId { get; set; }
    public required string Reference { get; set; }
    public required string Name { get; set; }
    public int Quantity { get; set; }

    /// <summary>Price before tax, as sold.</summary>
    public decimal UnitPrice { get; set; }

    /// <summary>The VAT rate of the order it was sold on.</summary>
    public decimal VatRate { get; set; }
}
