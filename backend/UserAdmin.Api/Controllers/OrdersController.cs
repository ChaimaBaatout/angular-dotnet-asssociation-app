using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UserAdmin.Api.Auth;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Data;
using UserAdmin.Api.Domain;
using static UserAdmin.Api.Localization.Texts;

namespace UserAdmin.Api.Controllers;

/// <summary>
/// Sales: quotes (devis) and orders. Neither takes stock: an order's articles leave stock with its delivery note.
/// </summary>
[ApiController]
[Route("api/orders")]
public class OrdersController(AppDbContext db) : ControllerBase
{
    /// <summary>Applied to new sales. Saved ones keep the rate they were created with.</summary>
    public const decimal VatRate = Payments.VatRate;

    [HttpGet]
    [Authorize(Permissions.OrdersRead)]
    public async Task<PagedResult<OrderSummaryDto>> List(
        string? search, PaymentStatus? paymentStatus, int? customerId, SaleKind? kind, int page = 1, int pageSize = 20)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.Orders.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            // Matches the customer's name, or the number with or without its ORD- or DEV- prefix and zeros.
            var term = search.Trim();
            var id = term.StartsWith(Numbers.QuotePrefix, StringComparison.OrdinalIgnoreCase)
                ? Numbers.Parse(term, Numbers.QuotePrefix)
                : Numbers.Parse(term, Numbers.OrderPrefix);
            query = id is not null
                ? query.Where(o => o.Id == id || o.Customer!.Name.Contains(term))
                : query.Where(o => o.Customer!.Name.Contains(term));
        }
        if (kind is not null) query = query.Where(o => o.Kind == kind);
        // Quotes have no payment, and an invoiced order's payment is on its invoice: they match no payment status.
        if (paymentStatus is not null)
            query = query.Where(o => o.Kind == SaleKind.Order && o.InvoiceId == null && o.PaymentStatus == paymentStatus);
        if (customerId is not null) query = query.Where(o => o.CustomerId == customerId);

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(o => o.OrderDate).ThenByDescending(o => o.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(o => new OrderSummaryDto(
                o.Id, o.OrderDate, o.CustomerId, o.Customer != null ? o.Customer.Name : null, o.Lines.Count,
                o.Total, o.PaymentStatus, o.AmountPaid, o.Total - o.AmountPaid, o.CreatedAt,
                o.InvoiceId, o.DeliveryNote != null ? o.DeliveryNote.Id : null,
                o.Kind, o.QuoteId, db.Orders.Where(c => c.QuoteId == o.Id).Select(c => (int?)c.Id).FirstOrDefault()))
            .ToListAsync();
        return new PagedResult<OrderSummaryDto>(items, total, page, pageSize);
    }

    [HttpGet("stats")]
    [Authorize(Permissions.OrdersRead)]
    public async Task<OrderStatsDto> Stats()
    {
        // What is owed on invoiced orders is counted on their invoices.
        var outstanding = db.Orders.AsNoTracking()
            .Where(o => o.Kind == SaleKind.Order && o.InvoiceId == null && o.PaymentStatus != PaymentStatus.Paid);
        return new OrderStatsDto(await outstanding.CountAsync(), await outstanding.SumAsync(o => o.Total - o.AmountPaid));
    }

    [HttpGet("{id:int}")]
    [Authorize(Permissions.OrdersRead)]
    public async Task<ActionResult<OrderDto>> Get(int id)
    {
        var order = await LoadDtoAsync(db, id);
        return order is null ? NotFound() : order;
    }

    [HttpPost]
    [Authorize(Permissions.OrdersWrite)]
    public async Task<ActionResult<OrderDto>> Create(SaveOrderRequest request)
    {
        if (!Enum.IsDefined(request.Kind))
        {
            ModelState.AddModelError(nameof(request.Kind), T("Choose a quote or an order."));
            return ValidationProblem(ModelState);
        }
        var order = new Order { VatRate = VatRate, Kind = request.Kind };
        if (await SaveAsync(order, request, []) is { } failed) return failed;
        return CreatedAtAction(nameof(Get), new { id = order.Id }, await LoadDtoAsync(db, order.Id));
    }

    [HttpPut("{id:int}")]
    [Authorize(Permissions.OrdersWrite)]
    public async Task<ActionResult<OrderDto>> Update(int id, SaveOrderRequest request)
    {
        var order = await db.Orders.Include(o => o.Lines).SingleOrDefaultAsync(o => o.Id == id);
        if (order is null) return NotFound();
        if (await LockedAsync(order, T("{0} is on invoice {1}, so it can no longer change."),
                T("{0} has delivery note {1}. Delete the delivery note to change the order.")) is { } locked)
            return locked;
        if (await ConvertedOrderIdAsync(order.Id) is { } convertedId)
            return Conflict(T("{0} was turned into order {1}, so it can no longer change.",
                Numbers.Quote(order.Id), Numbers.Order(convertedId)));

        if (await SaveAsync(order, request, order.Lines.ToList()) is { } failed) return failed;
        return (await LoadDtoAsync(db, id))!;
    }

    [HttpPut("{id:int}/payment")]
    [Authorize(Permissions.OrdersWrite)]
    public async Task<ActionResult<OrderDto>> UpdatePayment(int id, SavePaymentRequest request)
    {
        var order = await db.Orders.SingleOrDefaultAsync(o => o.Id == id);
        if (order is null) return NotFound();
        if (order.Kind == SaleKind.Quote)
            return Conflict(T("{0} is a quote: turn it into an order to record a payment.", Numbers.Quote(id)));
        if (order.InvoiceId is { } invoiceId)
            return Conflict(T("{0} is on invoice {1}: record the payment on the invoice.",
                Numbers.Order(id), Numbers.Invoice(invoiceId)));

        if (ApplyPayment(order, request.PaymentStatus, request.AmountPaid) is { } invalid) return invalid;
        order.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        return (await LoadDtoAsync(db, id))!;
    }

    /// <summary>
    /// Makes an order from the quote, with the same customer, articles, prices and VAT rate, dated today. The quote
    /// then stays as it was, linked to the order.
    /// </summary>
    [HttpPost("{id:int}/convert")]
    [Authorize(Permissions.OrdersWrite)]
    public async Task<ActionResult<OrderDto>> Convert(int id)
    {
        var quote = await db.Orders.AsNoTracking().Include(o => o.Lines).SingleOrDefaultAsync(o => o.Id == id);
        if (quote is null) return NotFound();
        if (quote.Kind != SaleKind.Quote) return Conflict(T("{0} is already an order.", Numbers.Order(id)));
        if (await ConvertedOrderIdAsync(id) is { } existing) return AlreadyConverted(id, existing);

        var order = new Order
        {
            Kind = SaleKind.Order,
            QuoteId = quote.Id,
            OrderDate = DateOnly.FromDateTime(DateTime.Today),
            CustomerId = quote.CustomerId,
            Notes = quote.Notes,
            VatRate = quote.VatRate,
            Subtotal = quote.Subtotal,
            VatAmount = quote.VatAmount,
            Total = quote.Total,
            PaymentStatus = PaymentStatus.NotPaid,
            Lines = quote.Lines.OrderBy(l => l.Id).Select(l => new OrderLine
            {
                ArticleId = l.ArticleId, Reference = l.Reference, Name = l.Name, Quantity = l.Quantity, UnitPrice = l.UnitPrice,
            }).ToList(),
        };
        db.Orders.Add(order);
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            // Converted by someone else at the same time; the unique index on QuoteId refused this one.
            db.ChangeTracker.Clear();
            if (await ConvertedOrderIdAsync(id) is not { } other) throw;
            return AlreadyConverted(id, other);
        }
        return CreatedAtAction(nameof(Get), new { id = order.Id }, await LoadDtoAsync(db, order.Id));
    }

    /// <summary>Deletes the sale. An order saved before delivery notes took stock puts its quantities back.</summary>
    [HttpDelete("{id:int}")]
    [Authorize(Permissions.OrdersWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var order = await db.Orders.Include(o => o.Lines).SingleOrDefaultAsync(o => o.Id == id);
        if (order is null) return NotFound();
        if (await LockedAsync(order, T("{0} is on invoice {1}, so it cannot be deleted."),
                T("{0} has delivery note {1}. Delete the delivery note first.")) is { } locked)
            return locked;

        await using var transaction = await db.Database.BeginTransactionAsync();
        if (order.StockOut) await Stock.ReturnAsync(db, order.Lines.Select(l => (l.ArticleId, l.Quantity)));
        // An order made from this quote stays, without its link.
        if (order.Kind == SaleKind.Quote)
            await db.Orders.Where(o => o.QuoteId == id).ExecuteUpdateAsync(s => s.SetProperty(o => o.QuoteId, (int?)null));
        db.Orders.Remove(order);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return NoContent();
    }

    /// <summary>
    /// Replaces the sale's details and lines. Only an order whose stock is already out (saved before delivery notes
    /// took stock) moves stock to match: its old lines go back, then the new ones come out.
    /// </summary>
    private async Task<ActionResult?> SaveAsync(Order order, SaveOrderRequest request, IReadOnlyList<OrderLine> oldLines)
    {
        if (request.OrderDate.Year < 2000) ModelState.AddModelError(nameof(request.OrderDate), T("Enter the order date."));
        if (request.CustomerId is not null && !await db.Customers.AnyAsync(c => c.Id == request.CustomerId))
            ModelState.AddModelError(nameof(request.CustomerId), T("This customer does not exist."));

        var articleIds = request.Lines.Select(l => l.ArticleId).Distinct().ToList();
        var articles = await db.Articles.AsNoTracking().Where(a => articleIds.Contains(a.Id))
            .Select(a => new { a.Id, a.Reference, a.Name, a.IsActive })
            .ToDictionaryAsync(a => a.Id);
        var alreadyOnOrder = oldLines.Select(l => l.ArticleId).ToHashSet();
        foreach (var articleId in articleIds)
        {
            if (!articles.TryGetValue(articleId, out var article))
                ModelState.AddModelError(nameof(request.Lines), T("An article on this order no longer exists."));
            else if (!article.IsActive && !alreadyOnOrder.Contains(articleId))
                ModelState.AddModelError(nameof(request.Lines), T("{0} is inactive, so it cannot be added.", article.Reference));
        }
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        await using var transaction = await db.Database.BeginTransactionAsync();
        if (order.StockOut)
        {
            await Stock.ReturnAsync(db, oldLines.Select(l => (l.ArticleId, l.Quantity)));
            // Rolled back when the transaction is disposed, which also restores the old lines' stock.
            if (await Stock.TakeAsync(db, request.Lines.Select(l => (l.ArticleId, l.Quantity))) is { } shortage)
                return NotEnoughStock(shortage);
        }

        order.OrderDate = request.OrderDate;
        order.CustomerId = request.CustomerId;
        order.Notes = Input.Optional(request.Notes);
        order.Lines.Clear();
        order.Lines.AddRange(request.Lines.Select(l => new OrderLine
        {
            ArticleId = l.ArticleId,
            Reference = articles[l.ArticleId].Reference,
            Name = articles[l.ArticleId].Name,
            Quantity = l.Quantity,
            UnitPrice = Math.Round(l.UnitPrice, 3, MidpointRounding.AwayFromZero),
        }));
        order.Subtotal = order.Lines.Sum(l => l.Quantity * l.UnitPrice);
        order.VatAmount = Math.Round(order.Subtotal * order.VatRate, 3, MidpointRounding.AwayFromZero);
        order.Total = order.Subtotal + order.VatAmount;
        if (order.Kind == SaleKind.Quote)
        {
            order.PaymentStatus = PaymentStatus.NotPaid;
            order.AmountPaid = 0;
        }
        else if (ApplyPayment(order, request.PaymentStatus, request.AmountPaid) is { } invalid) return invalid;
        order.UpdatedAt = DateTimeOffset.UtcNow;

        if (order.Id == 0) db.Orders.Add(order);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return null;
    }

    private Task<int?> ConvertedOrderIdAsync(int quoteId) =>
        db.Orders.Where(o => o.QuoteId == quoteId).Select(o => (int?)o.Id).FirstOrDefaultAsync();

    private ActionResult? ApplyPayment(Order order, PaymentStatus status, decimal amountPaid)
    {
        if (Payments.Apply(order, status, amountPaid) is not { } error) return null;
        ModelState.AddModelError(nameof(SavePaymentRequest.AmountPaid), error);
        return ValidationProblem(ModelState);
    }

    /// <summary>
    /// The conflict to answer when the order is invoiced or delivered, which freezes it. The messages take the order
    /// number and then the invoice or delivery note number.
    /// </summary>
    private async Task<ActionResult?> LockedAsync(Order order, string invoicedMessage, string deliveredMessage)
    {
        if (order.InvoiceId is { } invoiceId)
            return Conflict(string.Format(invoicedMessage, Numbers.Order(order.Id), Numbers.Invoice(invoiceId)));
        var deliveryNoteId = await db.DeliveryNotes.Where(d => d.OrderId == order.Id).Select(d => (int?)d.Id)
            .SingleOrDefaultAsync();
        return deliveryNoteId is { } noteId
            ? Conflict(string.Format(deliveredMessage, Numbers.Order(order.Id), Numbers.DeliveryNote(noteId)))
            : null;
    }

    private ConflictObjectResult AlreadyConverted(int quoteId, int orderId) =>
        Conflict(T("{0} was already turned into order {1}.", Numbers.Quote(quoteId), Numbers.Order(orderId)));

    private ConflictObjectResult NotEnoughStock(string detail) =>
        Conflict(new ProblemDetails { Status = StatusCodes.Status409Conflict, Title = "Not enough stock", Detail = detail });

    private ConflictObjectResult Conflict(string detail) =>
        Conflict(new ProblemDetails { Status = StatusCodes.Status409Conflict, Title = "Conflict", Detail = detail });

    /// <summary>Also used by delivery notes, which show their order.</summary>
    internal static async Task<OrderDto?> LoadDtoAsync(AppDbContext db, int id) =>
        await db.Orders.AsNoTracking().Where(o => o.Id == id)
            .Select(o => new OrderDto(
                o.Id,
                o.OrderDate,
                o.Customer == null ? null : new OrderCustomerDto(o.Customer.Id, o.Customer.Name, o.Customer.Address,
                    o.Customer.City, o.Customer.Phone, o.Customer.Email, o.Customer.TaxNumber),
                o.Notes,
                o.Lines.OrderBy(l => l.Id).Select(l => new OrderLineDto(
                    l.Id, l.ArticleId, l.Reference, l.Name, l.Quantity, l.UnitPrice, l.Quantity * l.UnitPrice)).ToList(),
                o.VatRate, o.Subtotal, o.VatAmount, o.Total, o.PaymentStatus, o.AmountPaid, o.Total - o.AmountPaid,
                o.CreatedAt, o.UpdatedAt, o.InvoiceId, o.DeliveryNote != null ? o.DeliveryNote.Id : null,
                o.Kind, o.StockOut, o.QuoteId,
                db.Orders.Where(c => c.QuoteId == o.Id).Select(c => (int?)c.Id).FirstOrDefault()))
            .SingleOrDefaultAsync();
}
