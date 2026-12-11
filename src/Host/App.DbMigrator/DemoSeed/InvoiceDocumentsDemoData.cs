using Mediator;
using Trislab.Modules.InvoiceDocuments.Contracts;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Customers;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Documents;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Items;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Settings;
using Trislab.Modules.Parties.Contracts;
using Trislab.Modules.Parties.Contracts.v1.Parties;

namespace App.DbMigrator.DemoSeed;

/// <summary>
/// The demo data of the InvoiceDocuments module for one demo tenant (call it inside the tenant's scope), made through
/// the module's own commands, the way a user makes it: a made-up Slovenian issuer (the Slovenian rule pack is
/// registered), two customers (parties of the Parties demo data, with a customer profile), three items, and one
/// document of each kind and state: a pro forma, a paid invoice, an open invoice, a credit note to the paid one, and a
/// draft. Every name, number and account is invented; the tax number only passes the checksum. It runs once per
/// tenant: a document means the data is there, and every step before the first document is safe to repeat, so a half-run
/// (a failure after the issuer, the customers or the items) is finished by the next run, never duplicated. The parties come first (PartiesDemoData), because a customer is
/// a profile on a party. init-repo-setup deletes this file with the module.
/// </summary>
internal static class InvoiceDocumentsDemoData
{
    public static async Task<bool> SeedAsync(IMediator mediator, string tenantName, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(mediator);
        // The documents come last and need the issuer, the customers and the items, so they are the guard; the steps
        // before them look first and only add what is missing.
        var existing = await mediator.Send(new GetDocumentsQuery(PageSize: 1), cancellationToken);
        if (existing.TotalCount > 0)
        {
            return false;
        }

        await mediator.Send(new UpdateIssuerProfileCommand(
            Name: $"{tenantName} d.o.o.",
            AddressLine: "Demo street 1",
            PostalCode: "1000",
            City: "Ljubljana",
            CountryCode: "SI",
            TaxNumber: "SI12345679",
            Iban: "SI56 0000 0000 0000 000",
            Email: "billing@example.com",
            DefaultCurrency: "EUR",
            DefaultPaymentTermDays: 15), cancellationToken);

        var company = await CustomerOfAsync(mediator, PartyKind.Organization, "Example Builders Ltd", "office@example-builders.test", "SI10000011", "Pays within 15 days", cancellationToken);
        var household = await CustomerOfAsync(mediator, PartyKind.Person, "Marko Sample", "marko@sample.test", null, null, cancellationToken);

        var consulting = await ItemAsync(mediator, "Consulting", "One hour of consulting", "h", 60m, "S", cancellationToken);
        var hosting = await ItemAsync(mediator, "Website hosting", "Hosting for one month", "month", 25m, "S", cancellationToken);
        var guide = await ItemAsync(mediator, "Printed guide", "A printed user guide", "pcs", 15m, "R1", cancellationToken);

        var proForma = await DraftAsync(mediator, DocumentType.ProForma, company, null, cancellationToken, (consulting, 10m));
        await mediator.Send(new IssueDocumentCommand(proForma), cancellationToken);

        var paid = await DraftAsync(mediator, DocumentType.Invoice, company, null, cancellationToken, (consulting, 4m), (hosting, 1m));
        await mediator.Send(new IssueDocumentCommand(paid), cancellationToken);
        await mediator.Send(new MarkDocumentPaidCommand(paid), cancellationToken);

        var open = await DraftAsync(mediator, DocumentType.Invoice, household, null, cancellationToken, (guide, 2m), (hosting, 1m));
        await mediator.Send(new IssueDocumentCommand(open), cancellationToken);

        var creditNote = await DraftAsync(mediator, DocumentType.CreditNote, company, paid, cancellationToken, (consulting, 1m));
        await mediator.Send(new IssueDocumentCommand(creditNote), cancellationToken);

        await DraftAsync(mediator, DocumentType.Invoice, household, null, cancellationToken, (consulting, 2m));

        return true;
    }

    /// <summary>
    /// Gives the demo party of that name a customer profile and returns its <c>PartyId</c>, which is the customer's id.
    /// The party is the one the Parties demo data made; when the tenant already had other parties that data was
    /// skipped, so the party is created here (made-up data) instead. A tax number that passes the Slovenian checksum
    /// is set, since the rule pack checks a customer's.
    /// </summary>
    private static async Task<Guid> CustomerOfAsync(
        IMediator mediator, PartyKind kind, string partyName, string email, string? taxNumber, string? note, CancellationToken cancellationToken)
    {
        var parties = await mediator.Send(new GetPartiesQuery(Search: partyName, PageSize: 5), cancellationToken);
        var party = parties.Items.FirstOrDefault(p => p.Name == partyName);
        if (party is null)
        {
            var created = await mediator.Send(new CreatePartyCommand(
                kind, partyName, email, null, taxNumber, "Sample road 10", "2000", "Maribor", "SI", "sl-SI", null), cancellationToken);
            return await CustomerProfileAsync(mediator, created, note, cancellationToken);
        }

        if (taxNumber is not null && party.TaxNumber != taxNumber)
        {
            await mediator.Send(new UpdatePartyCommand(
                party.Id, party.Name, party.Email, party.Phone, taxNumber, party.AddressLine, party.PostalCode, party.City,
                party.CountryCode, party.Language, party.OrganizationId), cancellationToken);
        }

        return await CustomerProfileAsync(mediator, party.Id, note, cancellationToken);
    }

    /// <summary>The customer profile of a party: the existing one, or a new one.</summary>
    private static async Task<Guid> CustomerProfileAsync(IMediator mediator, Guid partyId, string? note, CancellationToken cancellationToken)
    {
        var customers = await mediator.Send(new GetCustomersQuery(PageSize: 100), cancellationToken);
        return customers.Items.Any(c => c.Id == partyId)
            ? partyId
            : await mediator.Send(new CreateCustomerCommand(partyId, note), cancellationToken);
    }

    /// <summary>The item of that name, or a new one.</summary>
    private static async Task<Guid> ItemAsync(
        IMediator mediator, string name, string description, string unit, decimal unitPrice, string taxCode, CancellationToken cancellationToken)
    {
        var items = await mediator.Send(new GetItemsQuery(Search: name, PageSize: 20), cancellationToken);
        var found = items.Items.FirstOrDefault(i => i.Name == name);
        return found?.Id ?? await mediator.Send(new CreateItemCommand(name, description, unit, unitPrice, taxCode), cancellationToken);
    }

    private static ValueTask<Guid> DraftAsync(
        IMediator mediator,
        DocumentType type,
        Guid customerId,
        Guid? referenceDocumentId,
        CancellationToken cancellationToken,
        params (Guid ItemId, decimal Quantity)[] lines) =>
        mediator.Send(
            new CreateDocumentDraftCommand(
                type,
                customerId,
                Currency: null,
                DueDate: null,
                Notes: null,
                referenceDocumentId,
                lines.Select(l => new DocumentLineInput(l.ItemId, null, l.Quantity, null, null, null)).ToList()),
            cancellationToken);
}
