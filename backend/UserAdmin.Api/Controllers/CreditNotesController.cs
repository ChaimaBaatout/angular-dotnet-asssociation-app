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
/// Return invoices (factures de retour, avoirs): articles brought back from an invoice. They go back in stock and
/// their total is taken off what the customer owes on the invoice.
/// </summary>
[ApiController]
[Route("api/credit-notes")]
public class CreditNotesController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    [Authorize(Permissions.InvoicesRead)]
    public async Task<PagedResult<CreditNoteSummaryDto>> List(
        string? search, int? invoiceId, int? customerId, int page = 1, int pageSize = 20)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.CreditNotes.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            var noteId = Numbers.Parse(term, Numbers.CreditNotePrefix);
            var searchedInvoiceId = Numbers.Parse(term, Numbers.InvoicePrefix);
            query = query.Where(c => c.Id == noteId || c.InvoiceId == searchedInvoiceId || c.Invoice.Customer.Name.Contains(term));
        }
        if (invoiceId is not null) query = query.Where(c => c.InvoiceId == invoiceId);
        if (customerId is not null) query = query.Where(c => c.Invoice.CustomerId == customerId);

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(c => c.CreditNoteDate).ThenByDescending(c => c.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => new CreditNoteSummaryDto(
                c.Id, c.CreditNoteDate, c.InvoiceId, c.Invoice.CustomerId, c.Invoice.Customer.Name, c.Lines.Count, c.Total))
            .ToListAsync();
        return new PagedResult<CreditNoteSummaryDto>(items, total, page, pageSize);
    }

    [HttpGet("{id:int}")]
    [Authorize(Permissions.InvoicesRead)]
    public async Task<ActionResult<CreditNoteDto>> Get(int id)
    {
        var note = await LoadDtoAsync(id);
        return note is null ? NotFound() : note;
    }

    /// <summary>The invoice's lines, with how many of each were already returned and can still be.</summary>
    [HttpGet("returnable")]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<ActionResult<IReadOnlyList<ReturnableLineDto>>> Returnable(int invoiceId)
    {
        if (!await db.Invoices.AnyAsync(i => i.Id == invoiceId)) return NotFound();
        return (await ReturnableAsync(invoiceId)).Values.ToList();
    }

    [HttpPost]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<ActionResult<CreditNoteDto>> Create(CreateCreditNoteRequest request)
    {
        if (request.CreditNoteDate.Year < 2000)
            ModelState.AddModelError(nameof(request.CreditNoteDate), T("Enter the return date."));
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        // Serializable so two returns made at the same time cannot both bring back the last units sold.
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == request.InvoiceId);
        if (invoice is null)
        {
            ModelState.AddModelError(nameof(request.InvoiceId), T("This invoice does not exist."));
            return ValidationProblem(ModelState);
        }

        var returnable = await ReturnableAsync(invoice.Id);
        var requested = request.Lines.GroupBy(l => l.OrderLineId).Select(g => (OrderLineId: g.Key, Quantity: g.Sum(l => l.Quantity))).ToList();
        foreach (var (orderLineId, quantity) in requested)
        {
            if (!returnable.TryGetValue(orderLineId, out var line))
                ModelState.AddModelError(nameof(request.Lines), T("An article to return is not on this invoice, or was not delivered."));
            else if (quantity > line.Returnable)
                ModelState.AddModelError(nameof(request.Lines), line.Returnable == 0
                    ? T("{0} has already been returned in full.", line.Reference)
                    : T("Only {0} of {1} can still be returned.", line.Returnable, line.Reference));
        }
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        var articleIds = await db.OrderLines.Where(l => requested.Select(r => r.OrderLineId).Contains(l.Id))
            .ToDictionaryAsync(l => l.Id, l => l.ArticleId);
        var note = new CreditNote
        {
            CreditNoteDate = request.CreditNoteDate,
            InvoiceId = invoice.Id,
            Reason = Input.Optional(request.Reason),
        };
        note.Lines.AddRange(requested.Select(r => new CreditNoteLine
        {
            OrderLineId = r.OrderLineId,
            ArticleId = articleIds[r.OrderLineId],
            Reference = returnable[r.OrderLineId].Reference,
            Name = returnable[r.OrderLineId].Name,
            Quantity = r.Quantity,
            UnitPrice = returnable[r.OrderLineId].UnitPrice,
            VatRate = returnable[r.OrderLineId].VatRate,
        }));
        note.Subtotal = note.Lines.Sum(l => l.Quantity * l.UnitPrice);
        // VAT is rounded once per rate, as on the orders it comes from.
        note.VatAmount = note.Lines.GroupBy(l => l.VatRate)
            .Sum(g => Payments.RoundMoney(g.Sum(l => l.Quantity * l.UnitPrice) * g.Key));
        note.Total = note.Subtotal + note.VatAmount;

        foreach (var back in note.Lines.GroupBy(l => l.ArticleId))
        {
            var quantity = back.Sum(l => l.Quantity);
            await db.Articles.Where(a => a.Id == back.Key)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Quantity, a => a.Quantity + quantity));
        }

        invoice.ReturnedTotal += note.Total;
        invoice.UpdatedAt = DateTimeOffset.UtcNow;
        Payments.Settle(invoice);
        db.CreditNotes.Add(note);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();

        return CreatedAtAction(nameof(Get), new { id = note.Id }, await LoadDtoAsync(note.Id));
    }

    /// <summary>
    /// Deletes the return invoice: its articles come back out of stock and the customer owes its total again. Refused
    /// when some of the returned articles were sold since, because the stock is no longer there.
    /// </summary>
    [HttpDelete("{id:int}")]
    [Authorize(Permissions.InvoicesWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var note = await db.CreditNotes.Include(c => c.Lines).Include(c => c.Invoice).SingleOrDefaultAsync(c => c.Id == id);
        if (note is null) return NotFound();

        await using var transaction = await db.Database.BeginTransactionAsync();
        foreach (var back in note.Lines.GroupBy(l => l.ArticleId))
        {
            var quantity = back.Sum(l => l.Quantity);
            var updated = await db.Articles.Where(a => a.Id == back.Key && a.Quantity >= quantity)
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.Quantity, a => a.Quantity - quantity));
            if (updated == 0)
            {
                var available = await db.Articles.Where(a => a.Id == back.Key).Select(a => a.Quantity).SingleAsync();
                return Conflict(new ProblemDetails
                {
                    Status = StatusCodes.Status409Conflict,
                    Title = "Not enough stock",
                    Detail = T("Only {0} of {1} are left in stock, so {2} cannot be taken back out. Some have probably been sold.",
                        available, back.First().Reference, quantity),
                });
            }
        }

        note.Invoice.ReturnedTotal -= note.Total;
        note.Invoice.UpdatedAt = DateTimeOffset.UtcNow;
        Payments.Settle(note.Invoice);
        db.CreditNotes.Remove(note);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return NoContent();
    }

    private async Task<Dictionary<int, ReturnableLineDto>> ReturnableAsync(int invoiceId)
    {
        // Only articles that left stock can come back: those of delivered orders.
        var lines = await db.Orders.Where(o => o.InvoiceId == invoiceId && o.StockOut)
            .SelectMany(o => o.Lines.Select(l => new { Line = l, o.VatRate, o.OrderDate }))
            .OrderBy(x => x.OrderDate).ThenBy(x => x.Line.OrderId).ThenBy(x => x.Line.Id)
            .Select(x => new
            {
                x.Line.Id, x.Line.OrderId, x.Line.Reference, x.Line.Name, x.Line.Quantity, x.Line.UnitPrice, x.VatRate,
                Returned = db.CreditNoteLines.Where(c => c.OrderLineId == x.Line.Id).Sum(c => (int?)c.Quantity) ?? 0,
            })
            .ToListAsync();
        // Insertion order is kept, so the lines list in invoice order.
        return lines.ToDictionary(l => l.Id, l => new ReturnableLineDto(
            l.Id, l.OrderId, l.Reference, l.Name, l.Quantity, l.Returned, l.Quantity - l.Returned, l.UnitPrice, l.VatRate));
    }

    private async Task<CreditNoteDto?> LoadDtoAsync(int id)
    {
        var note = await db.CreditNotes.AsNoTracking().Where(c => c.Id == id)
            .Select(c => new
            {
                c.Id, c.CreditNoteDate, c.InvoiceId, c.Invoice.InvoiceDate, c.Reason, c.Subtotal, c.VatAmount, c.Total,
                c.CreatedAt,
                Customer = new OrderCustomerDto(c.Invoice.Customer.Id, c.Invoice.Customer.Name, c.Invoice.Customer.Address,
                    c.Invoice.Customer.City, c.Invoice.Customer.Phone, c.Invoice.Customer.Email, c.Invoice.Customer.TaxNumber),
                Lines = c.Lines.OrderBy(l => l.Id).Select(l => new CreditNoteLineDto(
                    l.Id, l.OrderLineId, l.Reference, l.Name, l.Quantity, l.UnitPrice, l.VatRate, l.Quantity * l.UnitPrice)).ToList(),
            })
            .SingleOrDefaultAsync();
        if (note is null) return null;

        var rates = note.Lines.Select(l => l.VatRate).Distinct().ToList();
        return new CreditNoteDto(note.Id, note.CreditNoteDate, note.InvoiceId, note.InvoiceDate, note.Customer, note.Reason,
            note.Lines, rates.Count == 1 ? rates[0] : null, note.Subtotal, note.VatAmount, note.Total, note.CreatedAt);
    }
}
