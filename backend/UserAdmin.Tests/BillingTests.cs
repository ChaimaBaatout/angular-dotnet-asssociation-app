using System.Net;
using System.Net.Http.Json;
using UserAdmin.Api.Contracts;
using UserAdmin.Api.Domain;

namespace UserAdmin.Tests;

[Collection("api")]
public class BillingTests(ApiFixture api)
{
    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.Today);

    private static string Unique(string prefix) => $"{prefix} {Guid.NewGuid():N}";

    private static async Task<ArticleDto> CreateArticleAsync(HttpClient admin, int quantity) =>
        await (await admin.PostAsJsonAsync("/api/articles", new SaveArticleRequest(
            Unique("REF"), "Air filter", "Mann", "Filters", null, null, null, null, 20m, 100m, quantity, 0)))
            .ReadAsync<ArticleDto>();

    private static async Task<int> CreateCustomerAsync(HttpClient admin) =>
        (await (await admin.PostAsJsonAsync("/api/customers", new SaveContactRequest(
            Unique("Garage"), null, null, null, "12 rue de Marseille", "Tunis", "1112223C/A/M/000", null)))
            .ReadAsync<ContactDto>()).Id;

    private static async Task<OrderDto> CreateOrderAsync(
        HttpClient admin, int? customerId, int articleId, int quantity, decimal unitPrice,
        PaymentStatus status = PaymentStatus.NotPaid, decimal amountPaid = 0) =>
        await (await admin.PostAsJsonAsync("/api/orders", new SaveOrderRequest(
            Today, customerId, null, [new OrderLineRequest(articleId, quantity, unitPrice)], status, amountPaid)))
            .ReadAsync<OrderDto>();

    private static SaveOrderRequest Unchanged(OrderDto order) =>
        new(order.OrderDate, order.Customer?.Id, "changed", order.Lines.Select(l => new OrderLineRequest(l.ArticleId, l.Quantity, l.UnitPrice)).ToList(),
            order.PaymentStatus, order.AmountPaid);

    private static async Task<int> StockOfAsync(HttpClient admin, int articleId) =>
        (await admin.GetFromJsonAsync<ArticleDto>($"/api/articles/{articleId}"))!.Quantity;

    private static async Task DeliverAsync(HttpClient admin, int orderId) =>
        (await admin.PostAsJsonAsync("/api/delivery-notes", new SaveDeliveryNoteRequest(orderId, Today, null, null)))
            .EnsureSuccessStatusCode();

    [Fact]
    public async Task An_invoice_bills_several_orders_adds_the_stamp_duty_and_carries_their_payments()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 20);
        var customerId = await CreateCustomerAsync(admin);
        var first = await CreateOrderAsync(admin, customerId, article.Id, 2, 50m, PaymentStatus.PartiallyPaid, 40m); // 119
        var second = await CreateOrderAsync(admin, customerId, article.Id, 1, 100m); // 119

        var billable = await admin.GetFromJsonAsync<List<OrderOptionDto>>($"/api/invoices/billable-orders?customerId={customerId}");
        Assert.Equal([first.Id, second.Id], billable!.Select(o => o.Id));

        var created = await admin.PostAsJsonAsync("/api/invoices",
            new CreateInvoiceRequest(customerId, Today, " Avril ", [second.Id, first.Id]));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var invoice = await created.ReadAsync<InvoiceDto>();

        Assert.Equal([first.Id, second.Id], invoice.Orders.Select(o => o.Id));
        Assert.Equal(200m, invoice.Subtotal);
        Assert.Equal(38m, invoice.VatAmount);
        Assert.Equal(1m, invoice.StampDuty);
        Assert.Equal(239m, invoice.Total);
        Assert.Equal(0.19m, invoice.VatRate);
        Assert.Equal(40m, invoice.AmountPaid);
        Assert.Equal(199m, invoice.AmountDue);
        Assert.Equal(PaymentStatus.PartiallyPaid, invoice.PaymentStatus);
        Assert.Equal("Avril", invoice.Notes);
        Assert.True(invoice.CanDelete);

        // The orders are now frozen, and their payment is on the invoice.
        var order = (await admin.GetFromJsonAsync<OrderDto>($"/api/orders/{first.Id}"))!;
        Assert.Equal(invoice.Id, order.InvoiceId);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/orders/{first.Id}", Unchanged(order))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await admin.PutAsJsonAsync($"/api/orders/{first.Id}/payment", new SavePaymentRequest(PaymentStatus.Paid, 0))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/orders/{first.Id}")).StatusCode);
        Assert.Empty((await admin.GetFromJsonAsync<List<OrderOptionDto>>($"/api/invoices/billable-orders?customerId={customerId}"))!);

        var paid = await (await admin.PutAsJsonAsync($"/api/invoices/{invoice.Id}/payment",
            new SavePaymentRequest(PaymentStatus.Paid, 0))).ReadAsync<InvoiceDto>();
        Assert.Equal(239m, paid.AmountPaid);
        Assert.Equal(0m, paid.AmountDue);
        Assert.False(paid.CanDelete);
    }

    [Fact]
    public async Task An_invoice_refuses_walk_in_orders_other_customers_and_orders_already_invoiced()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 20);
        var customerId = await CreateCustomerAsync(admin);
        var otherCustomerId = await CreateCustomerAsync(admin);
        var mine = await CreateOrderAsync(admin, customerId, article.Id, 1, 10m);
        var theirs = await CreateOrderAsync(admin, otherCustomerId, article.Id, 1, 10m);
        var walkIn = await CreateOrderAsync(admin, null, article.Id, 1, 10m);

        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync("/api/invoices", new CreateInvoiceRequest(customerId, Today, null, [mine.Id, theirs.Id]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync("/api/invoices", new CreateInvoiceRequest(customerId, Today, null, [walkIn.Id]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync("/api/invoices", new CreateInvoiceRequest(customerId, Today, null, []))).StatusCode);

        (await admin.PostAsJsonAsync("/api/invoices", new CreateInvoiceRequest(customerId, Today, null, [mine.Id]))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict,
            (await admin.PostAsJsonAsync("/api/invoices", new CreateInvoiceRequest(customerId, Today, null, [mine.Id]))).StatusCode);
    }

    [Fact]
    public async Task Deleting_an_invoice_frees_its_orders_with_their_own_payments()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 20);
        var customerId = await CreateCustomerAsync(admin);
        var order = await CreateOrderAsync(admin, customerId, article.Id, 1, 100m, PaymentStatus.PartiallyPaid, 19m);

        var invoice = await (await admin.PostAsJsonAsync("/api/invoices",
            new CreateInvoiceRequest(customerId, Today, null, [order.Id]))).ReadAsync<InvoiceDto>();
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/invoices/{invoice.Id}")).StatusCode);

        var freed = (await admin.GetFromJsonAsync<OrderDto>($"/api/orders/{order.Id}"))!;
        Assert.Null(freed.InvoiceId);
        Assert.Equal(19m, freed.AmountPaid);
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/orders/{order.Id}", Unchanged(freed))).StatusCode);

        // Once a payment is recorded on the invoice, deleting it would lose that payment.
        var again = await (await admin.PostAsJsonAsync("/api/invoices",
            new CreateInvoiceRequest(customerId, Today, null, [order.Id]))).ReadAsync<InvoiceDto>();
        (await admin.PutAsJsonAsync($"/api/invoices/{again.Id}/payment", new SavePaymentRequest(PaymentStatus.Paid, 0)))
            .EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/invoices/{again.Id}")).StatusCode);
    }

    [Fact]
    public async Task A_delivery_note_is_one_per_order_and_freezes_the_order_until_it_is_deleted()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 20);
        var customerId = await CreateCustomerAsync(admin);
        var order = await CreateOrderAsync(admin, customerId, article.Id, 3, 10m);

        var created = await admin.PostAsJsonAsync("/api/delivery-notes",
            new SaveDeliveryNoteRequest(order.Id, Today, " Dépôt de Ben Arous ", null));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var note = await created.ReadAsync<DeliveryNoteDto>();
        Assert.Equal(order.Id, note.Order.Id);
        Assert.Equal("Dépôt de Ben Arous", note.DeliveryAddress);
        Assert.Equal(3, note.Order.Lines.Single().Quantity);
        // The articles left stock with the delivery note.
        Assert.Equal(17, await StockOfAsync(admin, article.Id));

        Assert.Equal(HttpStatusCode.Conflict,
            (await admin.PostAsJsonAsync("/api/delivery-notes", new SaveDeliveryNoteRequest(order.Id, Today, null, null))).StatusCode);
        Assert.Equal(note.Id, (await admin.GetFromJsonAsync<OrderDto>($"/api/orders/{order.Id}"))!.DeliveryNoteId);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync($"/api/orders/{order.Id}", Unchanged(order))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/orders/{order.Id}")).StatusCode);
        Assert.DoesNotContain((await admin.GetFromJsonAsync<List<OrderOptionDto>>("/api/delivery-notes/deliverable-orders?search=" +
            Uri.EscapeDataString($"ORD-{order.Id:00000}")))!, o => o.Id == order.Id);

        var found = await admin.GetFromJsonAsync<PagedResult<DeliveryNoteSummaryDto>>($"/api/delivery-notes?search=BL-{note.Id:00000}");
        Assert.Equal(3, found!.Items.Single().Quantity);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/delivery-notes/{note.Id}")).StatusCode);
        Assert.Equal(20, await StockOfAsync(admin, article.Id));
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync($"/api/orders/{order.Id}", Unchanged(order))).StatusCode);
    }

    [Fact]
    public async Task A_return_invoice_puts_stock_back_and_lowers_what_the_customer_owes()
    {
        var admin = await api.AdminClientAsync();
        var article = await CreateArticleAsync(admin, quantity: 10);
        var customerId = await CreateCustomerAsync(admin);
        var order = await CreateOrderAsync(admin, customerId, article.Id, 4, 25m); // 100 + 19 VAT
        var invoice = await (await admin.PostAsJsonAsync("/api/invoices",
            new CreateInvoiceRequest(customerId, Today, null, [order.Id]))).ReadAsync<InvoiceDto>();

        // Nothing can come back before it is delivered.
        Assert.Empty((await admin.GetFromJsonAsync<List<ReturnableLineDto>>($"/api/credit-notes/returnable?invoiceId={invoice.Id}"))!);
        await DeliverAsync(admin, order.Id);
        (await admin.PutAsJsonAsync($"/api/invoices/{invoice.Id}/payment", new SavePaymentRequest(PaymentStatus.Paid, 0)))
            .EnsureSuccessStatusCode(); // 120 with the stamp duty
        Assert.Equal(6, await StockOfAsync(admin, article.Id));

        var lineId = order.Lines.Single().Id;
        var created = await admin.PostAsJsonAsync("/api/credit-notes",
            new CreateCreditNoteRequest(invoice.Id, Today, "Wrong model", [new CreditNoteLineRequest(lineId, 1), new CreditNoteLineRequest(lineId, 1)]));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var credit = await created.ReadAsync<CreditNoteDto>();
        Assert.Equal(2, credit.Lines.Single().Quantity);
        Assert.Equal(50m, credit.Subtotal);
        Assert.Equal(9.5m, credit.VatAmount);
        Assert.Equal(59.5m, credit.Total);
        Assert.Equal(8, await StockOfAsync(admin, article.Id));

        // The delivery note stays while articles of it are returned.
        var noteId = (await admin.GetFromJsonAsync<OrderDto>($"/api/orders/{order.Id}"))!.DeliveryNoteId!.Value;
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/delivery-notes/{noteId}")).StatusCode);

        var after = (await admin.GetFromJsonAsync<InvoiceDto>($"/api/invoices/{invoice.Id}"))!;
        Assert.Equal(59.5m, after.ReturnedTotal);
        Assert.Equal(60.5m, after.NetTotal);
        Assert.Equal(59.5m, after.RefundDue);
        Assert.Equal(PaymentStatus.Paid, after.PaymentStatus);

        var returnable = await admin.GetFromJsonAsync<List<ReturnableLineDto>>($"/api/credit-notes/returnable?invoiceId={invoice.Id}");
        Assert.Equal(2, returnable!.Single().Returnable);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsJsonAsync("/api/credit-notes",
            new CreateCreditNoteRequest(invoice.Id, Today, null, [new CreditNoteLineRequest(lineId, 3)]))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/invoices/{invoice.Id}")).StatusCode);

        // Deleting the return takes the articles back out of stock and the customer owes its total again.
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/credit-notes/{credit.Id}")).StatusCode);
        Assert.Equal(6, await StockOfAsync(admin, article.Id));
        var restored = (await admin.GetFromJsonAsync<InvoiceDto>($"/api/invoices/{invoice.Id}"))!;
        Assert.Equal(0m, restored.ReturnedTotal);
        Assert.Equal(0m, restored.RefundDue);
        Assert.Equal(PaymentStatus.Paid, restored.PaymentStatus);
    }
}
