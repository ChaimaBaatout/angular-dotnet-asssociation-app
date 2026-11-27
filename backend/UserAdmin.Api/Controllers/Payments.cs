using UserAdmin.Api.Domain;
using static UserAdmin.Api.Localization.Texts;

namespace UserAdmin.Api.Controllers;

internal static class Payments
{
    /// <summary>The VAT rate applied to new orders and purchases. Saved ones keep the rate they were created with.</summary>
    public const decimal VatRate = 0.19m;

    /// <summary>
    /// Sets the payment. Paid means the whole total and Not paid means nothing, so the amount is only read for a
    /// partial payment. Returns the error to show when the amount does not fit, and then leaves the document as it was.
    /// </summary>
    public static string? Apply(IPayable document, PaymentStatus status, decimal amountPaid)
    {
        var amount = status switch
        {
            PaymentStatus.Paid => document.Total,
            PaymentStatus.PartiallyPaid => Math.Round(amountPaid, 3, MidpointRounding.AwayFromZero),
            _ => 0m,
        };
        if (status == PaymentStatus.PartiallyPaid && (amount <= 0 || amount >= document.Total))
            return T("A partial payment must be more than 0 and less than the total of {0:0.000}.", document.Total);

        document.PaymentStatus = status;
        document.AmountPaid = amount;
        return null;
    }

    /// <summary>
    /// Sets the status from the amount received, after the total changed (a return lowers it). An amount above the
    /// total stays as it is and counts as Paid: the difference is owed back to the customer.
    /// </summary>
    public static void Settle(IPayable document) =>
        document.PaymentStatus = document.AmountPaid <= 0 ? PaymentStatus.NotPaid
            : document.AmountPaid >= document.Total ? PaymentStatus.Paid
            : PaymentStatus.PartiallyPaid;

    public static decimal RoundMoney(decimal value) => Math.Round(value, 3, MidpointRounding.AwayFromZero);
}

/// <summary>Document numbers are formed from the id. They must match the frontend's number functions.</summary>
internal static class Numbers
{
    public const string OrderPrefix = "ORD-";
    public const string QuotePrefix = "DEV-";
    public const string DeliveryNotePrefix = "BL-";
    public const string InvoicePrefix = "FAC-";
    public const string CreditNotePrefix = "AV-";

    public static string Order(int id) => $"{OrderPrefix}{id:00000}";
    public static string Quote(int id) => $"{QuotePrefix}{id:00000}";
    public static string Sale(Order sale) => sale.Kind == SaleKind.Quote ? Quote(sale.Id) : Order(sale.Id);
    public static string DeliveryNote(int id) => $"{DeliveryNotePrefix}{id:00000}";
    public static string Invoice(int id) => $"{InvoicePrefix}{id:00000}";
    public static string CreditNote(int id) => $"{CreditNotePrefix}{id:00000}";

    /// <summary>The id in a number typed with or without its prefix and zeros, such as FAC-00012 or 12.</summary>
    public static int? Parse(string term, string prefix)
    {
        var digits = term.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) ? term[prefix.Length..] : term;
        return int.TryParse(digits, out var id) ? id : null;
    }
}
