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
/// Delivery notes (bons de livraison): one per order, printing its lines. Making one takes the order's articles out of
/// stock, and deleting it puts them back.
/// </summary>
[ApiController]
[Route("api/delivery-notes")]
public class DeliveryNotesController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    [Authorize(Permissions.DeliveriesRead)]
    public async Task<PagedResult<DeliveryNoteSummaryDto>> List(string? search, int? customerId, int page = 1, int pageSize = 20)
    {
        page = Math.Max(page, 1);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.DeliveryNotes.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            // The delivery note number, its order's number, or the customer's name.
            var term = search.Trim();
            var noteId = Numbers.Parse(term, Numbers.DeliveryNotePrefix);
            var orderId = Numbers.Parse(term, Numbers.OrderPrefix);
            query = query.Where(d => d.Id == noteId || d.OrderId == orderId || d.Order.Customer!.Name.Contains(term));
        }
        if (customerId is not null) query = query.Where(d => d.Order.CustomerId == customerId);

        var total = await query.CountAsync();
        var items = await query.OrderByDescending(d => d.DeliveryDate).ThenByDescending(d => d.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(d => new DeliveryNoteSummaryDto(
                d.Id, d.DeliveryDate, d.OrderId, d.Order.OrderDate, d.Order.CustomerId,
                d.Order.Customer != null ? d.Order.Customer.Name : null,
                d.Order.Lines.Count, d.Order.Lines.Sum(l => l.Quantity), d.Order.InvoiceId))
            .ToListAsync();
        return new PagedResult<DeliveryNoteSummaryDto>(items, total, page, pageSize);
    }

    [HttpGet("{id:int}")]
    [Authorize(Permissions.DeliveriesRead)]
    public async Task<ActionResult<DeliveryNoteDto>> Get(int id)
    {
        var note = await LoadDtoAsync(id);
        return note is null ? NotFound() : note;
    }

    /// <summary>Orders without a delivery note, the latest first, matching the order number or customer.</summary>
    [HttpGet("deliverable-orders")]
    [Authorize(Permissions.DeliveriesWrite)]
    public async Task<IReadOnlyList<OrderOptionDto>> DeliverableOrders(string? search)
    {
        var query = db.Orders.AsNoTracking().Where(o => o.Kind == SaleKind.Order && o.DeliveryNote == null);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            var orderId = Numbers.Parse(term, Numbers.OrderPrefix);
            query = query.Where(o => o.Id == orderId || o.Customer!.Name.Contains(term));
        }
        return await query.OrderByDescending(o => o.OrderDate).ThenByDescending(o => o.Id).Take(20)
            .Select(o => new OrderOptionDto(o.Id, o.OrderDate, o.CustomerId, o.Customer != null ? o.Customer.Name : null,
                o.Lines.Count, o.Subtotal, o.VatAmount, o.Total, o.AmountPaid))
            .ToListAsync();
    }

    [HttpPost]
    [Authorize(Permissions.DeliveriesWrite)]
    public async Task<ActionResult<DeliveryNoteDto>> Create(SaveDeliveryNoteRequest request)
    {
        var order = await db.Orders.Include(o => o.Lines).SingleOrDefaultAsync(o => o.Id == request.OrderId);
        if (order is null)
            ModelState.AddModelError(nameof(request.OrderId), T("This order does not exist."));
        else if (order.Kind == SaleKind.Quote)
            ModelState.AddModelError(nameof(request.OrderId),
                T("{0} is a quote. Turn it into an order to deliver it.", Numbers.Quote(order.Id)));
        if (Validate(request) is { } invalid) return invalid;

        var existing = await db.DeliveryNotes.Where(d => d.OrderId == request.OrderId).Select(d => (int?)d.Id).SingleOrDefaultAsync();
        if (existing is { } existingId) return AlreadyDelivered(request.OrderId, existingId);

        // The articles leave stock now. Orders saved before delivery notes took stock already have it out.
        await using var transaction = await db.Database.BeginTransactionAsync();
        if (!order!.StockOut)
        {
            if (await Stock.TakeAsync(db, order.Lines.Select(l => (l.ArticleId, l.Quantity))) is { } shortage)
                return Conflict(new ProblemDetails
                {
                    Status = StatusCodes.Status409Conflict,
                    Title = "Not enough stock",
                    Detail = shortage,
                });
            order.StockOut = true;
        }

        var note = new DeliveryNote { OrderId = request.OrderId };
        Apply(note, request);
        db.DeliveryNotes.Add(note);
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException)
        {
            // Another delivery note was made for this order at the same time; the unique index refused this one, and
            // disposing the transaction puts the stock back.
            await transaction.RollbackAsync();
            db.ChangeTracker.Clear();
            var otherId = await db.DeliveryNotes.Where(d => d.OrderId == request.OrderId).Select(d => (int?)d.Id).SingleOrDefaultAsync();
            if (otherId is null) throw;
            return AlreadyDelivered(request.OrderId, otherId.Value);
        }
        await transaction.CommitAsync();
        return CreatedAtAction(nameof(Get), new { id = note.Id }, await LoadDtoAsync(note.Id));
    }

    [HttpPut("{id:int}")]
    [Authorize(Permissions.DeliveriesWrite)]
    public async Task<ActionResult<DeliveryNoteDto>> Update(int id, SaveDeliveryNoteRequest request)
    {
        var note = await db.DeliveryNotes.SingleOrDefaultAsync(d => d.Id == id);
        if (note is null) return NotFound();
        if (Validate(request) is { } invalid) return invalid;

        Apply(note, request);
        await db.SaveChangesAsync();
        return (await LoadDtoAsync(id))!;
    }

    /// <summary>
    /// Deletes the delivery note and puts its articles back in stock. Its order can then change again, unless it is
    /// invoiced. Refused once articles of the order were returned, since those are already back in stock.
    /// </summary>
    [HttpDelete("{id:int}")]
    [Authorize(Permissions.DeliveriesWrite)]
    public async Task<IActionResult> Delete(int id)
    {
        var note = await db.DeliveryNotes.Include(d => d.Order).ThenInclude(o => o.Lines).SingleOrDefaultAsync(d => d.Id == id);
        if (note is null) return NotFound();
        var lineIds = note.Order.Lines.Select(l => l.Id).ToList();
        if (await db.CreditNoteLines.AnyAsync(c => lineIds.Contains(c.OrderLineId)))
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Conflict",
                Detail = T("Articles of {0} were returned. Delete its return invoices before the delivery note.",
                    Numbers.Order(note.OrderId)),
            });

        await using var transaction = await db.Database.BeginTransactionAsync();
        if (note.Order.StockOut)
        {
            await Stock.ReturnAsync(db, note.Order.Lines.Select(l => (l.ArticleId, l.Quantity)));
            note.Order.StockOut = false;
        }
        db.DeliveryNotes.Remove(note);
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
        return NoContent();
    }

    private ActionResult? Validate(SaveDeliveryNoteRequest request)
    {
        if (request.DeliveryDate.Year < 2000)
            ModelState.AddModelError(nameof(request.DeliveryDate), T("Enter the delivery date."));
        return ModelState.IsValid ? null : ValidationProblem(ModelState);
    }

    private static void Apply(DeliveryNote note, SaveDeliveryNoteRequest request)
    {
        note.DeliveryDate = request.DeliveryDate;
        note.DeliveryAddress = Input.Optional(request.DeliveryAddress);
        note.Notes = Input.Optional(request.Notes);
    }

    private ConflictObjectResult AlreadyDelivered(int orderId, int noteId) =>
        Conflict(new ProblemDetails
        {
            Status = StatusCodes.Status409Conflict,
            Title = "Conflict",
            Detail = T("{0} already has delivery note {1}.", Numbers.Order(orderId), Numbers.DeliveryNote(noteId)),
        });

    private async Task<DeliveryNoteDto?> LoadDtoAsync(int id)
    {
        var note = await db.DeliveryNotes.AsNoTracking().Where(d => d.Id == id).SingleOrDefaultAsync();
        if (note is null) return null;
        var order = await OrdersController.LoadDtoAsync(db, note.OrderId);
        return new DeliveryNoteDto(note.Id, note.DeliveryDate, note.DeliveryAddress, note.Notes, order!, note.CreatedAt);
    }
}
