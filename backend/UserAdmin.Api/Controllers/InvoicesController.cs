using System.Data;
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
/// Invoices (factures) billing one or more orders of a customer. Once invoiced, an order is frozen and its payment
/// moves to the invoice: what was already paid on the orders is carried over.
/// </summary>
[ApiController]
[Route("api/invoices")]
public class InvoicesController(AppDbContext db, IConfiguration configuration) : ControllerBase
{
    /// <summary>The stamp duty (timbre fiscal) on each new invoice, unless Invoicing:StampDuty says otherwise.</summary>
    public const decimal DefaultStampDuty = 1.000m;

    [HttpGet]
    [Authorize(Permissions.InvoicesRead)]
    public async Task<PagedResult<InvoiceSummaryDto>> List(
        string? search, PaymentStatus? paymentStatus, int? customerId, int page = 1, int pageSize = 20)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.Invoices.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            var invoiceId = Numbers.Parse(term, Numbers.InvoicePrefix);
            var orderId = Numbers.Parse(term, Numbers.OrderPrefix);
            query = query.Where(i => i.Id == invoiceId || i.Orders.Any(o => o.Id == orderId) || i.Customer.Name.Contains(term));
        }
        if (paymentStatus is not null) query = query.Where(i => i.PaymentStatus == paymentStatus);
        if (customerId is not null) query = query.Where(i => i.CustomerId == customerId);

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(i => i.InvoiceDate).ThenByDescending(i => i.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(i => new InvoiceSummaryDto(
                i.Id, i.InvoiceDate, i.CustomerId, i.Customer.Name, i.Orders.Count, i.Total, i.ReturnedTotal,
                i.Total - i.ReturnedTotal, i.PaymentStatus, i.AmountPaid,
                i.Total - i.ReturnedTotal > i.AmountPaid ? i.Total - i.ReturnedTotal - i.AmountPaid : 0,
                i.AmountPaid > i.Total - i.ReturnedTotal ? i.AmountPaid - (i.Total - i.ReturnedTotal) : 0,
                i.CreditNotes.Count))
            .ToListAsync();
        return new PagedResult<InvoiceSummaryDto>(items, total, page, pageSize);
    }

    /// <summary>Invoices not fully paid, and what is still owed on them.</summary>
    [HttpGet("stats")]
    [Authorize(Permissions.InvoicesRead)]
    public async Task<OrderStatsDto> Stats()
    {
        var outstanding = db.Invoices.AsNoTracking().Where(i => i.AmountPaid < i.Total - i.ReturnedTotal);
        return new OrderStatsDto(await outstanding.CountAsync(),
            await outstanding.SumAsync(i => i.Total - i.ReturnedTotal - i.AmountPaid));
    }

    [HttpGet("{id:int}")]
    [Authorize(Permissions.InvoicesRead)]
    public async Task<ActionResult<InvoiceDto>> Get(int id)
    {
        var invoice = await LoadDtoAsync(id);
        return invoice is null ? NotFound() : invoice;
    }

    /// <summary>The customer's orders not yet invoiced, oldest first, as they would appear on the invoice.</summary>
    [HttpGet("billable-orders")]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<IReadOnlyList<OrderOptionDto>> BillableOrders(int customerId) =>
        await db.Orders.AsNoTracking().Where(o => o.Kind == SaleKind.Order && o.CustomerId == customerId && o.InvoiceId == null)
            .OrderBy(o => o.OrderDate).ThenBy(o => o.Id)
            .Select(o => new OrderOptionDto(o.Id, o.OrderDate, o.CustomerId, o.Customer!.Name, o.Lines.Count,
                o.Subtotal, o.VatAmount, o.Total, o.AmountPaid))
            .ToListAsync();

    [HttpPost]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<ActionResult<InvoiceDto>> Create(CreateInvoiceRequest request)
    {
        if (request.InvoiceDate.Year < 2000)
            ModelState.AddModelError(nameof(request.InvoiceDate), T("Enter the invoice date."));
        if (!await db.Customers.AnyAsync(c => c.Id == request.CustomerId))
            ModelState.AddModelError(nameof(request.CustomerId), T("This customer does not exist."));
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        var orderIds = request.OrderIds.Distinct().ToList();

        // Serializable keeps the chosen orders from being invoiced or changed by someone else until this commits.
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var orders = await db.Orders.Where(o => orderIds.Contains(o.Id)).OrderBy(o => o.OrderDate).ThenBy(o => o.Id).ToListAsync();
        if (orders.Count != orderIds.Count)
            ModelState.AddModelError(nameof(request.OrderIds), T("An order on this invoice no longer exists."));
        foreach (var quote in orders.Where(o => o.Kind == SaleKind.Quote))
            ModelState.AddModelError(nameof(request.OrderIds), T("{0} is a quote. Turn it into an order to invoice it.", Numbers.Quote(quote.Id)));
        foreach (var order in orders.Where(o => o.CustomerId != request.CustomerId))
            ModelState.AddModelError(nameof(request.OrderIds), T("{0} belongs to another customer.", Numbers.Order(order.Id)));
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        if (orders.FirstOrDefault(o => o.InvoiceId != null) is { } invoiced)
            return Conflict(T("{0} is already on invoice {1}.", Numbers.Order(invoiced.Id), Numbers.Invoice(invoiced.InvoiceId!.Value)));

        var invoice = new Invoice
        {
            InvoiceDate = request.InvoiceDate,
            CustomerId = request.CustomerId,
            Notes = Input.Optional(request.Notes),
            Subtotal = orders.Sum(o => o.Subtotal),
            VatAmount = orders.Sum(o => o.VatAmount),
            StampDuty = Payments.RoundMoney(configuration.GetValue("Invoicing:StampDuty", DefaultStampDuty)),
            CarriedPayment = orders.Sum(o => o.AmountPaid),
        };
        invoice.Total = invoice.Subtotal + invoice.VatAmount + invoice.StampDuty;
        invoice.AmountPaid = invoice.CarriedPayment;
        Payments.Settle(invoice);
        invoice.Orders.AddRange(orders);
        db.Invoices.Add(invoice);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();

        return CreatedAtAction(nameof(Get), new { id = invoice.Id }, await LoadDtoAsync(invoice.Id));
    }

    /// <summary>Changes the date and notes. Its orders cannot change: delete the invoice and make a new one.</summary>
    [HttpPut("{id:int}")]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<ActionResult<InvoiceDto>> Update(int id, UpdateInvoiceRequest request)
    {
        var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id);
        if (invoice is null) return NotFound();
        if (request.InvoiceDate.Year < 2000)
        {
            ModelState.AddModelError(nameof(request.InvoiceDate), T("Enter the invoice date."));
            return ValidationProblem(ModelState);
        }

        invoice.InvoiceDate = request.InvoiceDate;
        invoice.Notes = Input.Optional(request.Notes);
        invoice.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        return (await LoadDtoAsync(id))!;
    }

    [HttpPut("{id:int}/payment")]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<ActionResult<InvoiceDto>> UpdatePayment(int id, SavePaymentRequest request)
    {
        var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id);
        if (invoice is null) return NotFound();

        if (Payments.Apply(invoice, request.PaymentStatus, request.AmountPaid) is { } error)
        {
            ModelState.AddModelError(nameof(request.AmountPaid), error);
            return ValidationProblem(ModelState);
        }
        invoice.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        return (await LoadDtoAsync(id))!;
    }

    /// <summary>
    /// Deletes the invoice and frees its orders, which get back the payments they had. Only while no payment was
    /// recorded on the invoice and it has no return invoice, so no money or stock movement is lost.
    /// </summary>
    [HttpDelete("{id:int}")]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var invoice = await db.Invoices.Include(i => i.Orders).SingleOrDefaultAsync(i => i.Id == id);
        if (invoice is null) return NotFound();
        if (await db.CreditNotes.AnyAsync(c => c.InvoiceId == id))
            return Conflict(T("{0} has return invoices. Delete them first.", Numbers.Invoice(id)));
        if (invoice.AmountPaid != invoice.CarriedPayment)
            return Conflict(T("A payment was recorded on {0}, so it cannot be deleted.", Numbers.Invoice(id)));

        foreach (var order in invoice.Orders) order.InvoiceId = null;
        db.Invoices.Remove(invoice);
        await db.SaveChangesAsync();
        return NoContent();
    }

    private ConflictObjectResult Conflict(string detail) =>
        Conflict(new ProblemDetails { Status = StatusCodes.Status409Conflict, Title = "Conflict", Detail = detail });

    private async Task<InvoiceDto?> LoadDtoAsync(int id)
    {
        var invoice = await db.Invoices.AsNoTracking().Where(i => i.Id == id)
            .Select(i => new
            {
                i.Id, i.InvoiceDate, i.Notes, i.Subtotal, i.VatAmount, i.StampDuty, i.Total, i.ReturnedTotal,
                i.PaymentStatus, i.AmountPaid, i.CarriedPayment, i.CreatedAt, i.UpdatedAt,
                Customer = new OrderCustomerDto(i.Customer.Id, i.Customer.Name, i.Customer.Address, i.Customer.City,
                    i.Customer.Phone, i.Customer.Email, i.Customer.TaxNumber),
                Orders = i.Orders.OrderBy(o => o.OrderDate).ThenBy(o => o.Id).Select(o => new InvoiceOrderDto(
                    o.Id, o.OrderDate,
                    o.Lines.OrderBy(l => l.Id).Select(l => new OrderLineDto(
                        l.Id, l.ArticleId, l.Reference, l.Name, l.Quantity, l.UnitPrice, l.Quantity * l.UnitPrice)).ToList(),
                    o.VatRate, o.Subtotal, o.VatAmount, o.Total, o.DeliveryNote != null ? o.DeliveryNote.Id : null)).ToList(),
                CreditNotes = i.CreditNotes.OrderBy(c => c.Id)
                    .Select(c => new InvoiceCreditNoteDto(c.Id, c.CreditNoteDate, c.Total)).ToList(),
            })
            .SingleOrDefaultAsync();
        if (invoice is null) return null;

        var net = invoice.Total - invoice.ReturnedTotal;
        var rates = invoice.Orders.Select(o => o.VatRate).Distinct().ToList();
        return new InvoiceDto(
            invoice.Id, invoice.InvoiceDate, invoice.Customer, invoice.Notes, invoice.Orders, invoice.CreditNotes,
            rates.Count == 1 ? rates[0] : null,
            invoice.Subtotal, invoice.VatAmount, invoice.StampDuty, invoice.Total, invoice.ReturnedTotal, net,
            invoice.PaymentStatus, invoice.AmountPaid, Math.Max(0, net - invoice.AmountPaid),
            Math.Max(0, invoice.AmountPaid - net),
            invoice.CreditNotes.Count == 0 && invoice.AmountPaid == invoice.CarriedPayment,
            invoice.CreatedAt, invoice.UpdatedAt);
    }
}
