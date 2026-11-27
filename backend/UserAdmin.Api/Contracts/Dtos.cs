using System.ComponentModel.DataAnnotations;
using UserAdmin.Api.Domain;

namespace UserAdmin.Api.Contracts;

public record LoginRequest(
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, StringLength(128)] string Password);

public record ChangePasswordRequest(
    [Required, StringLength(128)] string CurrentPassword,
    [Required, StringLength(128, MinimumLength = 5)] string NewPassword);

public record RegisterRequest(
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, StringLength(100)] string FirstName,
    [Required, StringLength(100)] string LastName);

public record ForgotPasswordRequest([Required, EmailAddress, StringLength(256)] string Email);

public record ResetPasswordRequest(
    [Required, StringLength(128)] string Token,
    [Required, StringLength(128, MinimumLength = 5)] string NewPassword);

public record QrLoginRequest([Required, StringLength(128)] string Token);

public record CreateQrCodeRequest([Required, StringLength(128)] string CurrentPassword);

public record QrCodeStatus(bool Enabled, DateTimeOffset? ExpiresAt);

public record QrCodeResponse(string Token, DateTimeOffset ExpiresAt);

public record SessionResponse(string AccessToken, CurrentUserDto User);

public record CurrentUserDto(
    int Id,
    string Email,
    string FirstName,
    string LastName,
    string? PhoneNumber,
    string ProfileName,
    IReadOnlyList<string> Permissions,
    bool MustChangePassword,
    string Language);

public record SetLanguageRequest([Required, RegularExpression("^(fr|en)$")] string Language);

public record UpdateMeRequest(
    [Required, StringLength(100)] string FirstName,
    [Required, StringLength(100)] string LastName,
    [Phone(ErrorMessage = "Enter a valid phone number."), StringLength(30)] string? PhoneNumber);

public record UserDto(
    int Id,
    string Email,
    string FirstName,
    string LastName,
    string? PhoneNumber,
    int ProfileId,
    string ProfileName,
    bool IsActive,
    bool IsLocked,
    bool IsPending,
    bool MustChangePassword,
    DateTimeOffset? LastLoginAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public record SaveUserRequest(
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, StringLength(100)] string FirstName,
    [Required, StringLength(100)] string LastName,
    [Phone(ErrorMessage = "Enter a valid phone number."), StringLength(30)] string? PhoneNumber,
    [Range(1, int.MaxValue)] int ProfileId,
    bool IsActive = true);

public record CreatedUserResponse(UserDto User, string TemporaryPassword);

public record TemporaryPasswordResponse(string TemporaryPassword);

public record PagedResult<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize);

public record ProfileDto(
    int Id,
    string Name,
    string? Description,
    bool IsSystem,
    bool IsDefault,
    IReadOnlyList<string> Permissions,
    int UserCount);

public record ProfileOptionDto(int Id, string Name);

public record SaveProfileRequest(
    [Required, StringLength(100)] string Name,
    [StringLength(500)] string? Description,
    [Required] IReadOnlyList<string> Permissions);

public record ContactDto(
    int Id,
    string Name,
    string? ContactName,
    string? Email,
    string? Phone,
    string? Address,
    string? City,
    string? TaxNumber,
    string? Notes,
    bool IsActive,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>A supplier or customer.</summary>
public record SaveContactRequest(
    [Required, StringLength(200)] string Name,
    [StringLength(200)] string? ContactName,
    [EmailAddress, StringLength(256)] string? Email,
    [Phone(ErrorMessage = "Enter a valid phone number."), StringLength(30)] string? Phone,
    [StringLength(300)] string? Address,
    [StringLength(100)] string? City,
    [StringLength(50)] string? TaxNumber,
    [StringLength(1000)] string? Notes,
    bool IsActive = true);

public record ContactOptionDto(int Id, string Name);

public record ArticleDto(
    int Id,
    string Reference,
    string Name,
    string? Brand,
    string? Category,
    string? Compatibility,
    string? Description,
    string? Location,
    int? SupplierId,
    string? SupplierName,
    decimal PurchasePrice,
    decimal SalePrice,
    int Quantity,
    int MinimumStock,
    bool IsLowStock,
    bool IsActive,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<int> ImageIds);

public record SaveArticleRequest(
    [Required, StringLength(50)] string Reference,
    [Required, StringLength(200)] string Name,
    [StringLength(100)] string? Brand,
    [StringLength(100)] string? Category,
    [StringLength(500)] string? Compatibility,
    [StringLength(1000)] string? Description,
    [StringLength(50)] string? Location,
    int? SupplierId,
    [Range(typeof(decimal), "0", "1000000000")] decimal PurchasePrice,
    [Range(typeof(decimal), "0", "1000000000")] decimal SalePrice,
    [Range(0, 1_000_000_000)] int Quantity,
    [Range(0, 1_000_000_000)] int MinimumStock,
    bool IsActive = true);

/// <summary>Stock figures for active articles. Stock value is at purchase price.</summary>
public record ArticleStatsDto(int Total, int LowStock, int OutOfStock, decimal StockValue);

/// <summary>
/// An active article to add to an order or a purchase, with its stock on hand. The purchase price is only filled in
/// for people who may record purchases.
/// </summary>
public record ArticleOptionDto(
    int Id, string Reference, string Name, string? Brand, decimal SalePrice, decimal? PurchasePrice, int Quantity);

/// <summary>The seller's details printed on orders, from the Company configuration section.</summary>
public record CompanyDto(string Name, string? Address, string? Phone, string? Email, string? TaxNumber);

public record OrderCustomerDto(int Id, string Name, string? Address, string? City, string? Phone, string? Email, string? TaxNumber);

public record OrderLineDto(int Id, int ArticleId, string Reference, string Name, int Quantity, decimal UnitPrice, decimal LineTotal);

public record OrderSummaryDto(
    int Id,
    DateOnly OrderDate,
    int? CustomerId,
    string? CustomerName,
    int LineCount,
    decimal Total,
    PaymentStatus PaymentStatus,
    decimal AmountPaid,
    decimal AmountDue,
    DateTimeOffset CreatedAt,
    int? InvoiceId,
    int? DeliveryNoteId,
    SaleKind Kind,
    int? QuoteId,
    int? ConvertedOrderId);

public record OrderDto(
    int Id,
    DateOnly OrderDate,
    OrderCustomerDto? Customer,
    string? Notes,
    IReadOnlyList<OrderLineDto> Lines,
    decimal VatRate,
    decimal Subtotal,
    decimal VatAmount,
    decimal Total,
    PaymentStatus PaymentStatus,
    decimal AmountPaid,
    decimal AmountDue,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    int? InvoiceId,
    int? DeliveryNoteId,
    SaleKind Kind,
    bool StockOut,
    /// <summary>For an order made from a quote, that quote.</summary>
    int? QuoteId,
    /// <summary>For a quote turned into an order, that order.</summary>
    int? ConvertedOrderId);

public record OrderLineRequest(
    int ArticleId,
    [Range(1, 1_000_000)] int Quantity,
    [Range(typeof(decimal), "0", "1000000000")] decimal UnitPrice);

/// <summary>
/// AmountPaid is only read for a partial payment: Paid means the whole total, NotPaid means nothing. Kind is only read
/// when creating, and a quote ignores the payment.
/// </summary>
public record SaveOrderRequest(
    DateOnly OrderDate,
    int? CustomerId,
    [StringLength(1000)] string? Notes,
    [Required, MinLength(1, ErrorMessage = "Add at least one article.")] IReadOnlyList<OrderLineRequest> Lines,
    PaymentStatus PaymentStatus,
    [Range(typeof(decimal), "0", "1000000000000")] decimal AmountPaid,
    SaleKind Kind = SaleKind.Order);

public record SavePaymentRequest(
    PaymentStatus PaymentStatus,
    [Range(typeof(decimal), "0", "1000000000000")] decimal AmountPaid);

/// <summary>Orders not fully paid, and what is still owed on them.</summary>
public record OrderStatsDto(int Outstanding, decimal AmountDue);

public record PurchaseSupplierDto(int Id, string Name, string? City, string? Phone, string? TaxNumber);

public record PurchaseSummaryDto(
    int Id,
    DateOnly PurchaseDate,
    int SupplierId,
    string SupplierName,
    string? SupplierReference,
    int LineCount,
    decimal Total,
    PaymentStatus PaymentStatus,
    decimal AmountPaid,
    decimal AmountDue,
    DateTimeOffset CreatedAt);

public record PurchaseDto(
    int Id,
    DateOnly PurchaseDate,
    PurchaseSupplierDto Supplier,
    string? SupplierReference,
    string? Notes,
    IReadOnlyList<OrderLineDto> Lines,
    decimal VatRate,
    decimal Subtotal,
    decimal VatAmount,
    decimal Total,
    PaymentStatus PaymentStatus,
    decimal AmountPaid,
    decimal AmountDue,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

/// <summary>Line prices are costs before tax. AmountPaid is only read for a partial payment.</summary>
public record SavePurchaseRequest(
    DateOnly PurchaseDate,
    [Range(1, int.MaxValue, ErrorMessage = "Choose a supplier.")] int SupplierId,
    [StringLength(50)] string? SupplierReference,
    [StringLength(1000)] string? Notes,
    [Required, MinLength(1, ErrorMessage = "Add at least one article.")] IReadOnlyList<OrderLineRequest> Lines,
    PaymentStatus PaymentStatus,
    [Range(typeof(decimal), "0", "1000000000000")] decimal AmountPaid);

/// <summary>Purchases not fully paid, and what is still owed to suppliers.</summary>
public record PurchaseStatsDto(int Outstanding, decimal AmountDue);

public record StockCountDto(
    int Id,
    int Year,
    StockCountStatus Status,
    string? Notes,
    int LineCount,
    int CountedCount,
    int DifferenceCount,
    // Counted minus expected, at cost, over counted lines: negative when stock is missing.
    decimal DifferenceValue,
    // Counted quantities at cost.
    decimal CountedValue,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ValidatedAt,
    string? ValidatedBy);

public record StockCountLineDto(
    int Id,
    int? ArticleId,
    string Reference,
    string Name,
    string? Category,
    string? Location,
    int ExpectedQuantity,
    int? CountedQuantity,
    int? Difference,
    decimal UnitCost,
    decimal? DifferenceValue,
    DateTimeOffset? CountedAt,
    string? CountedBy);

public record CreateStockCountRequest([Range(2000, 2100)] int Year, [StringLength(1000)] string? Notes);

/// <summary>An empty quantity clears the count.</summary>
public record CountLineRequest([Range(0, 1_000_000_000)] int? CountedQuantity);

public record MonthAmountsDto(int Month, decimal Purchases, decimal Sales);

/// <summary>A name with an amount. An empty name means none was given, such as no category; null stands for everything else put together.</summary>
public record NamedAmountDto(string? Name, decimal Amount);

public record ReorderItemDto(
    int ArticleId,
    string Reference,
    string Name,
    string? SupplierName,
    int Quantity,
    int MinimumStock,
    decimal MonthlySales,
    int SuggestedQuantity,
    decimal EstimatedCost);

public record DormantItemDto(int ArticleId, string Reference, string Name, int Quantity, decimal Value, DateOnly? LastSoldOn);

/// <summary>
/// Supply figures. Amounts for the year are before tax; stock figures are as of now, at purchase price.
/// </summary>
public record SupplyDashboardDto(
    int Year,
    IReadOnlyList<int> Years,
    decimal StockValue,
    int ActiveArticles,
    int ToReorder,
    int OutOfStock,
    decimal PurchasesTotal,
    decimal SalesTotal,
    decimal OwedToSuppliers,
    IReadOnlyList<MonthAmountsDto> Months,
    IReadOnlyList<NamedAmountDto> TopSuppliers,
    IReadOnlyList<NamedAmountDto> StockByCategory,
    IReadOnlyList<ReorderItemDto> Reorder,
    IReadOnlyList<DormantItemDto> Dormant,
    decimal DormantValue);

/// <summary>An order to choose for a delivery note or an invoice.</summary>
public record OrderOptionDto(
    int Id,
    DateOnly OrderDate,
    int? CustomerId,
    string? CustomerName,
    int LineCount,
    decimal Subtotal,
    decimal VatAmount,
    decimal Total,
    decimal AmountPaid);

public record DeliveryNoteSummaryDto(
    int Id,
    DateOnly DeliveryDate,
    int OrderId,
    DateOnly OrderDate,
    int? CustomerId,
    string? CustomerName,
    int LineCount,
    int Quantity,
    int? InvoiceId);

public record DeliveryNoteDto(
    int Id,
    DateOnly DeliveryDate,
    string? DeliveryAddress,
    string? Notes,
    OrderDto Order,
    DateTimeOffset CreatedAt);

/// <summary>OrderId is only read when creating: a delivery note stays with its order.</summary>
public record SaveDeliveryNoteRequest(
    int OrderId,
    DateOnly DeliveryDate,
    [StringLength(500)] string? DeliveryAddress,
    [StringLength(1000)] string? Notes);

public record InvoiceSummaryDto(
    int Id,
    DateOnly InvoiceDate,
    int CustomerId,
    string CustomerName,
    int OrderCount,
    decimal Total,
    decimal ReturnedTotal,
    decimal NetTotal,
    PaymentStatus PaymentStatus,
    decimal AmountPaid,
    decimal AmountDue,
    decimal RefundDue,
    int CreditNoteCount);

public record InvoiceOrderDto(
    int Id,
    DateOnly OrderDate,
    IReadOnlyList<OrderLineDto> Lines,
    decimal VatRate,
    decimal Subtotal,
    decimal VatAmount,
    decimal Total,
    int? DeliveryNoteId);

public record InvoiceCreditNoteDto(int Id, DateOnly CreditNoteDate, decimal Total);

/// <summary>
/// NetTotal is what the customer owes once returns are taken off. RefundDue is what was paid beyond it, owed back to
/// the customer. VatRate is null when the orders were made at different rates.
/// </summary>
public record InvoiceDto(
    int Id,
    DateOnly InvoiceDate,
    OrderCustomerDto Customer,
    string? Notes,
    IReadOnlyList<InvoiceOrderDto> Orders,
    IReadOnlyList<InvoiceCreditNoteDto> CreditNotes,
    decimal? VatRate,
    decimal Subtotal,
    decimal VatAmount,
    decimal StampDuty,
    decimal Total,
    decimal ReturnedTotal,
    decimal NetTotal,
    PaymentStatus PaymentStatus,
    decimal AmountPaid,
    decimal AmountDue,
    decimal RefundDue,
    bool CanDelete,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public record CreateInvoiceRequest(
    int CustomerId,
    DateOnly InvoiceDate,
    [StringLength(1000)] string? Notes,
    [Required, MinLength(1, ErrorMessage = "Choose at least one order.")] IReadOnlyList<int> OrderIds);

public record UpdateInvoiceRequest(DateOnly InvoiceDate, [StringLength(1000)] string? Notes);

/// <summary>An invoiced line and how many of it can still come back.</summary>
public record ReturnableLineDto(
    int OrderLineId,
    int OrderId,
    string Reference,
    string Name,
    int Sold,
    int Returned,
    int Returnable,
    decimal UnitPrice,
    decimal VatRate);

public record CreditNoteSummaryDto(
    int Id,
    DateOnly CreditNoteDate,
    int InvoiceId,
    int CustomerId,
    string CustomerName,
    int LineCount,
    decimal Total);

public record CreditNoteLineDto(
    int Id,
    int OrderLineId,
    string Reference,
    string Name,
    int Quantity,
    decimal UnitPrice,
    decimal VatRate,
    decimal LineTotal);

public record CreditNoteDto(
    int Id,
    DateOnly CreditNoteDate,
    int InvoiceId,
    DateOnly InvoiceDate,
    OrderCustomerDto Customer,
    string? Reason,
    IReadOnlyList<CreditNoteLineDto> Lines,
    decimal? VatRate,
    decimal Subtotal,
    decimal VatAmount,
    decimal Total,
    DateTimeOffset CreatedAt);

public record CreditNoteLineRequest(int OrderLineId, [Range(1, 1_000_000)] int Quantity);

public record CreateCreditNoteRequest(
    int InvoiceId,
    DateOnly CreditNoteDate,
    [StringLength(1000)] string? Reason,
    [Required, MinLength(1, ErrorMessage = "Choose at least one article to return.")] IReadOnlyList<CreditNoteLineRequest> Lines);
