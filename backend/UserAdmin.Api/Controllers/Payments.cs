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

    public static decimal RoundMoney(decimal value) => Math.Round(value, 3, MidpointRounding.AwayFromZero);
}
